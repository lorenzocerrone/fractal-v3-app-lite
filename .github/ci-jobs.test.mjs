// The rule of the paths of CI, on lists of files: each row of the table of
// docs/follow-ups-plan.md, section 1. Run with `pixi run -e dev ci-rule`; the first
// job of the workflow runs it too.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JOBS, jobsFor, outputOf } from './ci-jobs.mjs';

const EXPLORERS = ['explorer_app', 'explorer_plain'];

test('files of docs/ alone run no test job', () => {
	assert.deepEqual(jobsFor(['docs/follow-ups-plan.md']), []);
	assert.deepEqual(jobsFor(['docs/roadmap.md', 'docs/mocks/centre-pane.html', 'docs/img/a.png']), []);
});

test('a page of Markdown at the root and the files of .claude/ run no test job', () => {
	assert.deepEqual(jobsFor(['README.md']), []);
	assert.deepEqual(jobsFor(['CLAUDE.md', '.claude/skills/build-step/SKILL.md', '.claude/settings.json']), []);
});

test('the three packages of the explorers run the two explorer jobs', () => {
	assert.deepEqual(jobsFor(['packages/explorer-core/src/lib/view.js']), EXPLORERS);
	assert.deepEqual(jobsFor(['packages/fractal-explorer/tests/explore.spec.js']), EXPLORERS);
	assert.deepEqual(jobsFor(['packages/ome-zarr-table-explorer/src/lib/catalogue.js']), EXPLORERS);
});

test('a Python file of an explorer runs the Linux jobs too, for the lint and the types', () => {
	assert.deepEqual(jobsFor(['packages/fractal-explorer/tests/fixtures/make_spike_fixture.py']), [
		'linux',
		...EXPLORERS
	]);
	assert.deepEqual(jobsFor(['packages/explorer-core/testing/expected.py']), ['linux', ...EXPLORERS]);
});

test('the UI of the app runs the UI tests and the explorer of the app', () => {
	assert.deepEqual(jobsFor(['packages/fractal-app-lite/ui/src/lib/words.js']), ['ui', 'explorer_app']);
	assert.deepEqual(jobsFor(['packages/fractal-app-lite/ui/package-lock.json']), ['ui', 'explorer_app']);
});

test('the MCP server runs the Linux jobs', () => {
	assert.deepEqual(jobsFor(['packages/fractal-mcp/src/fractal_mcp/server.py']), ['linux']);
	assert.deepEqual(jobsFor(['packages/fractal-mcp/tests/test_tools.py']), ['linux']);
});

test('anything else runs everything', () => {
	for (const file of [
		'packages/fractal-app-lite/src/fractal_app_lite/api.py',
		'packages/fractal-app-lite/tests/test_projects.py',
		'packages/fractal-engine/src/fractal_engine/__init__.py',
		'packages/fractal-roi-viewer/index.html',
		'tests/test_api.py',
		'pixi.toml',
		'pixi.lock',
		'.github/workflows/ci.yml',
		'.github/ci-jobs.mjs',
		'conftest.py',
		'.mcp.json'
	])
		assert.deepEqual(jobsFor([file]), JOBS, file);
});

test('the README of a package follows the rule of its package', () => {
	assert.deepEqual(jobsFor(['packages/explorer-core/README.md']), EXPLORERS);
	assert.deepEqual(jobsFor(['packages/fractal-hash/README.md']), JOBS);
});

test('a name that only looks like a rule runs everything', () => {
	assert.deepEqual(jobsFor(['packages/docs/a.py']), JOBS);
	assert.deepEqual(jobsFor(['docs.py']), JOBS);
	assert.deepEqual(jobsFor(['packages/fractal-app-lite/ui.py']), JOBS);
	assert.deepEqual(jobsFor(['packages/fractal-mcp-two/a.py']), JOBS);
	assert.deepEqual(jobsFor(['"docs/caf\\303\\251.md"']), JOBS);
});

test('a mix runs the jobs of each of its parts', () => {
	assert.deepEqual(jobsFor(['docs/roadmap.md', 'packages/fractal-mcp/src/fractal_mcp/server.py']), ['linux']);
	assert.deepEqual(
		jobsFor(['packages/fractal-mcp/tests/test_tools.py', 'packages/fractal-app-lite/ui/src/lib/words.js']),
		['linux', 'ui', 'explorer_app']
	);
	assert.deepEqual(
		jobsFor(['packages/fractal-app-lite/ui/src/app.css', 'packages/explorer-core/src/explorer.css']),
		['ui', 'explorer_app', 'explorer_plain']
	);
	assert.deepEqual(jobsFor(['docs/roadmap.md', 'packages/fractal-app-lite/src/fractal_app_lite/api.py']), JOBS);
});

test('no file at all is a case that the rule does not name: everything', () => {
	assert.deepEqual(jobsFor([]), JOBS);
});

test('the output names each job, true or false', () => {
	assert.equal(outputOf(['linux']), 'linux=true\nui=false\nexplorer_app=false\nexplorer_plain=false\n');
	assert.equal(outputOf([]), 'linux=false\nui=false\nexplorer_app=false\nexplorer_plain=false\n');
});

test('the command reads the files of its input, and --all runs everything', () => {
	const script = fileURLToPath(new URL('./ci-jobs.mjs', import.meta.url));
	const run = (args, input) => execFileSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
	assert.equal(run([], 'docs/roadmap.md\nREADME.md\n'), outputOf([]));
	assert.equal(run([], 'packages/fractal-mcp/pyproject.toml\n'), outputOf(['linux']));
	assert.equal(run(['--all'], ''), outputOf(JOBS));
});
