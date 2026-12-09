// A real Fractal app for the tests, on a home folder of its own: it writes the
// datasets that the explorer reads, with the real task packages. Needs the pixi
// environments app, tasks and basic-analysis-tasks.
import { expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');

const ANALYSIS = { package: 'basic-analysis-tasks', version: '0.1.0' };
const IMAGES = { from: [{ step: 'convert', output: 'image' }] };

/**
 * The workflow of the explorer's fixture: the scan and the conversion of the demo
 * (example tasks), then the segmentation, the measurement and the table of the plate
 * of basic-analysis-tasks.
 */
export function analysisWorkflow(demo, { minSize = 16 } = {}) {
	const [scan] = demo.scans;
	const convert = demo.steps.find((step) => step.id === 'convert');
	return {
		scans: [scan],
		steps: [
			convert,
			{
				id: 'segment',
				name: 'Segment nuclei',
				task: { ...ANALYSIS, name: 'threshold_segmentation' },
				parameters: { label_name: 'nuclei', channel: { index: 0 }, threshold: null, min_size: minSize },
				primary: IMAGES
			},
			{
				id: 'measure',
				name: 'Measure features',
				task: { ...ANALYSIS, name: 'measure_features' },
				parameters: { table_name: 'nuclei_features' },
				primary: IMAGES,
				secondary: { label: { related: [{ type: 'derived_from', from: [{ step: 'segment', output: 'label' }] }] } }
			},
			{
				id: 'plate_table',
				name: 'Plate table',
				task: { ...ANALYSIS, name: 'plate_table' },
				parameters: { table_name: 'nuclei_plate' },
				primary: { from: [{ scan: scan.id, output: 'plate' }] },
				secondary: {
					tables: { related: [{ type: 'descendant_of', from: [{ step: 'measure', output: 'table' }] }] }
				}
			}
		]
	};
}

/** A port that no process listens on now. */
function freePort() {
	return new Promise((done, failed) => {
		const probe = createServer();
		probe.once('error', failed);
		probe.listen(0, '127.0.0.1', () => {
			const { port } = /** @type {import('node:net').AddressInfo} */ (probe.address());
			probe.close(() => done(port));
		});
	});
}

/**
 * Start an app on `home`, on a free port; `use(app)` gets the requests to its API. The
 * app stops at the end, and its data stays. Only the app this starts answers: if it
 * stops before it is ready, the test fails, and no request goes to another app that
 * happens to listen on the port.
 */
export async function withApp(request, { home }, use) {
	const port = await freePort();
	const server = spawn('pixi', ['run', '-e', 'app', 'uvicorn', 'fractal_app_lite.api:app', '--host', '127.0.0.1', '--port', String(port)], {
		cwd: root,
		env: { ...process.env, FRACTAL_LITE_HOME: home },
		stdio: ['ignore', 'ignore', 'inherit'],
		detached: true
	});
	let exited = null;
	server.once('exit', (code) => (exited = code ?? 'a signal'));
	const base = `http://127.0.0.1:${port}/api`;
	try {
		await expect
			.poll(
				async () => {
					if (exited !== null) throw new Error(`the app stopped before it was ready (exit ${exited})`);
					return (await request.get(`${base}/health`).catch(() => null))?.ok() ?? false;
				},
				{ timeout: 120_000 }
			)
			.toBe(true);
		const { token } = await (await request.get(`${base}/session`)).json();
		const headers = { 'x-fractal-token': token };
		const send = async (method, path, data) => {
			const answer = await request.fetch(`${base}${path}`, { method, headers, data });
			expect(answer.ok(), `${method} ${path}: ${answer.status()} ${await answer.text()}`).toBe(true);
			return answer.json();
		};
		const app = {
			/** The address of the app: its page, and the explorer under /explorer/. */
			url: `http://127.0.0.1:${port}`,
			get: async (path) => (await request.get(`${base}${path}`)).json(),
			post: (path, data) => send('POST', path, data),
			put: (path, data) => send('PUT', path, data),
			delete: (path) => send('DELETE', path),
			/** One run of a dataset, to its end: its record. */
			async run(name) {
				const { run } = await app.post(`/datasets/${name}/runs`);
				await expect.poll(async () => (await app.get(`/runs/${run}`)).state, { timeout: 600_000 }).toBe('complete');
				return app.get(`/runs/${run}`);
			},
			/** A demo dataset with the workflow of the analysis, scanned. */
			async analysisDataset(name, shape, options) {
				await app.post('/demo', { name, ...shape });
				await app.post('/packages', { command: 'basic-analysis-tasks' });
				await app.put(`/datasets/${name}/workflow`, analysisWorkflow(await app.get(`/datasets/${name}/workflow`), options));
				await app.post(`/datasets/${name}/scan`, { scans: ['convert_init'] });
			}
		};
		return await use(app);
	} finally {
		if (exited === null) process.kill(-server.pid, 'SIGTERM');
	}
}
