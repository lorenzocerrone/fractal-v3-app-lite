import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alive, askFiles, viewerAddress } from './app.js';

/** An app that answers /api/session and /files, with a token that can change. */
function app({ tokens = ['one'], url = 'http://127.0.0.1:9100/abc/' } = {}) {
	const asked = [];
	let start = 0;
	const fetch = async (path, options = {}) => {
		asked.push([options.method ?? 'GET', path, options.headers?.['x-fractal-token'] ?? null]);
		if (path === '/api/session') return Response.json({ token: tokens[Math.min(start++, tokens.length - 1)] });
		if (path === '/api/datasets/my%20screen/files') {
			if (options.headers['x-fractal-token'] !== tokens.at(-1)) return Response.json({ detail: 'no token' }, { status: 401 });
			return Response.json({ url });
		}
		if (path === '/api/datasets/gone/files') return Response.json({ detail: 'no dataset gone' }, { status: 404 });
		return new Response('', { status: 404 });
	};
	return { fetch, asked };
}

test('the address of the files of a dataset, from the app, with no slash at the end', async () => {
	const { fetch, asked } = app();
	assert.equal(await askFiles('my screen', { fetch }), 'http://127.0.0.1:9100/abc');
	assert.deepEqual(asked.at(-1), ['POST', '/api/datasets/my%20screen/files', 'one']);
});

test('an app that started again: its new token, asked once', async () => {
	const { fetch, asked } = app({ tokens: ['old', 'new'] });
	assert.equal(await askFiles('my screen', { fetch }), 'http://127.0.0.1:9100/abc');
	assert.deepEqual(
		asked.filter(([, path]) => path.endsWith('/files')).map(([, , token]) => token),
		['old', 'new']
	);
	await assert.rejects(askFiles('gone', { fetch }), /no address of the files of gone: no dataset gone/);
});

test('a data service that answers, and one that is gone; the vizarr window of the app', async () => {
	const up = async (url, options) => (assert.equal(options.method, 'HEAD'), new Response(null, { status: url.endsWith('/fractal_dataset.json') ? 200 : 404 }));
	assert.equal(await alive('http://h/t', { fetch: up }), true);
	assert.equal(await alive('http://h/t', { fetch: async () => { throw new TypeError('failed'); } }), false);
	assert.equal(viewerAddress('my screen', 'plate.zarr/A/1/0', 'nuclei_ROI_table'), '/view/my%20screen?node=plate.zarr%2FA%2F1%2F0&table=nuclei_ROI_table');
});
