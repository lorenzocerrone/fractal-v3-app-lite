// The UI tests: a real app on a free home folder, in the Google Chrome of the machine.
// Run with `pixi run -e app ui-test`, which builds the UI first.
//
// The app runs its jobs and its system tasks from a folder `bin` of the test: links
// to the environment `tasks`, and two wrappers that a test turns on with a file in
// the home folder. `slow`: each example task waits two seconds and prints a line
// first. `fail-apply`: the apply fails, as a failure of the framework. The viewer
// is a fake napari, which writes its arguments to `viewer-args` in the home folder.
import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// A port that is free now, so that two checkouts on one machine can run their tests
// at the same time. The workers of Playwright read this file again: they keep the
// port of the first, as they keep its folder. `FRACTAL_LITE_UI_PORT` names a port.
const FREE_PORT = `const s = require('node:net').createServer();
s.listen(0, '127.0.0.1', () => { process.stdout.write(String(s.address().port)); s.close(); });`;
process.env.FRACTAL_LITE_UI_PORT ||= execFileSync(process.execPath, ['-e', FREE_PORT], { encoding: 'utf8' }).trim();
const PORT = Number(process.env.FRACTAL_LITE_UI_PORT);
const root = resolve(import.meta.dirname, '../../..');
// The workers of Playwright read this file again: they keep the folder of the first.
process.env.FRACTAL_LITE_UI_HOME ||= mkdtempSync(join(tmpdir(), 'fractal-lite-ui-'));
const home = process.env.FRACTAL_LITE_UI_HOME;
const bin = join(home, 'bin');

function testBin() {
	const tasks = join(root, '.pixi/envs/tasks/bin');
	mkdirSync(bin, { recursive: true });
	const wrapped = {
		'fractal-system-task': `if [ "$1" = apply ] && [ -e "${home}/fail-apply" ]; then
  echo "the UI test stops the apply" >&2; exit 1
fi`,
		'example-tasks': `if [ -e "${home}/slow" ]; then
  echo "the UI test makes this task slow" >&2; sleep 2
fi`
	};
	for (const name of readdirSync(tasks)) {
		const target = join(bin, name);
		try {
			if (name in wrapped) {
				writeFileSync(target, `#!/bin/sh\n${wrapped[name]}\nexec "${join(tasks, name)}" "$@"\n`, {
					mode: 0o755
				});
			} else symlinkSync(join(tasks, name), target);
		} catch (error) {
			if (error.code !== 'EEXIST') throw error;
		}
	}
}
testBin();
// The runner finds the task packages of an environment from what the installer wrote
// about each distribution. The test bin is a folder of links, so this says that the
// example package is installed there, as it is in the environment `tasks`.
const info = join(home, 'lib/python3/site-packages/example_tasks-1.0.0.dist-info');
mkdirSync(info, { recursive: true });
writeFileSync(join(info, 'METADATA'), 'Metadata-Version: 2.4\nName: example-tasks\nVersion: 1.0.0\nRequires-Dist: fractal-task-lib\n');
writeFileSync(join(info, 'entry_points.txt'), '[console_scripts]\nexample-tasks = example_tasks:main\n');
const viewer = join(home, 'viewer-bin');
mkdirSync(viewer, { recursive: true });
// The task packages that have their own environment, as with no test bin: the real plate.
const taskEnvs = Object.fromEntries(
	['cellvoyager-converter', 'basic-analysis-tasks']
		.map((name) => [name, join(root, '.pixi/envs', name, 'bin')])
		.filter(([name, folder]) => existsSync(join(folder, name)))
);
writeFileSync(join(viewer, 'napari'), `#!/bin/sh\necho "$@" > "${home}/viewer-args"\n`, { mode: 0o755 });

export default defineConfig({
	testDir: 'tests',
	timeout: 180_000,
	expect: { timeout: 60_000 },
	workers: 1,
	reporter: process.env.CI ? 'line' : 'list',
	use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
	// vizarr draws with WebGL. A machine with no graphics card, as in CI, draws it in
	// software, which Chrome does only when it is asked to.
	projects: [
		{
			name: 'chrome',
			use: { browserName: 'chromium', channel: 'chrome', launchOptions: { args: ['--enable-unsafe-swiftshader'] } }
		}
	],
	webServer: {
		command: `pixi run -e app uvicorn fractal_app_lite.api:app --host 127.0.0.1 --port ${PORT}`,
		cwd: root,
		url: `http://127.0.0.1:${PORT}/api/health`,
		env: {
			FRACTAL_LITE_HOME: home,
			FRACTAL_LITE_TASKS_BIN: bin,
			FRACTAL_LITE_VIEWER_BIN: viewer,
			FRACTAL_LITE_TASK_ENVS: JSON.stringify(taskEnvs)
		},
		reuseExistingServer: false,
		timeout: 120_000
	}
});
