// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { address, panelAddress, chosen, stateOf, sourceWords, packageLine, tasksOf, firstLine, resourceWords, removeWords } from './packages.js';

test('the address of a package, a version and a task', () => {
	assert.equal(address('example-tasks'), '/tasks/example-tasks');
	assert.equal(address('example-tasks', '1.0.0'), '/tasks/example-tasks?version=1.0.0');
	assert.equal(address('my tasks/x', '1.0+local', 'segment nuclei'), '/tasks/my%20tasks%2Fx?version=1.0%2Blocal&task=segment+nuclei');
	assert.equal(panelAddress('install'), '/tasks?show=install');
	// The page reads back what the address holds.
	const url = new URL(address('a', '1.0+local', 'segment nuclei'), 'http://x');
	assert.equal(url.searchParams.get('version'), '1.0+local');
	assert.equal(url.searchParams.get('task'), 'segment nuclei');
});

test('the package of an address', () => {
	const packages = [
		{ package: 'a', version: '1' },
		{ package: 'a', version: '2' },
		{ package: 'b', version: '1' }
	];
	assert.equal(chosen(packages, 'a', '2'), packages[1]);
	assert.equal(chosen(packages, 'a'), packages[0]);
	assert.equal(chosen(packages, 'a', '3'), null);
	assert.equal(chosen(packages, 'c'), null);
	assert.equal(chosen(packages, null), null);
});

test('the words of an environment', () => {
	assert.deepEqual(stateOf({ environment: { state: 'ok' } }), { tone: 'ok', text: 'Ready', title: 'Its environment has every command of the package.' });
	assert.equal(stateOf({ environment: { state: 'broken' } }).tone, 'refuse');
	assert.equal(stateOf({ environment: { state: 'missing' } }).text, 'No environment');
	assert.equal(stateOf(null).text, 'Unknown');
	assert.match(sourceWords('version'), /for this version/);
	assert.match(sourceWords('package'), /of its own$/);
	assert.match(sourceWords('default'), /^The default environment/);
});

test('one line about a package', () => {
	assert.equal(packageLine({ tasks: 4, scan_tasks: 1, used_by: [{}, {}] }), '4 tasks · 1 scan task · used by 2 projects');
	assert.equal(packageLine({ tasks: 1, scan_tasks: 0, used_by: [] }), '1 task · not used');
	assert.equal(packageLine({ tasks: 2, scan_tasks: 2, used_by: [{}] }), '2 tasks · 2 scan tasks · used by 1 project');
});

test('the tasks of a manifest, the scan tasks first', () => {
	const manifest = {
		tasks: [
			{ name: 'segment', ome_zarr_version: '0.5', description: 'Find the nuclei.\nWith a threshold.' },
			{ name: 'measure', ome_zarr_version: '0.5' }
		],
		scan_tasks: [{ name: 'convert_init', ome_zarr_version: '0.5', description: 'List the wells.' }]
	};
	const all = tasksOf(manifest);
	assert.deepEqual(all.map((one) => [one.task.name, one.scan]), [['convert_init', true], ['segment', false], ['measure', false]]);
	assert.equal(all[0].key, 'scan:convert_init:0.5');
	assert.deepEqual(tasksOf(manifest, ' NUCLEI ').map((one) => one.task.name), ['segment']);
	assert.deepEqual(tasksOf(manifest, 'meas').map((one) => one.task.name), ['measure']);
	assert.deepEqual(tasksOf(manifest, 'nothing'), []);
	assert.deepEqual(tasksOf(null), []);
	assert.deepEqual(tasksOf({ tasks: [] }), []);
	assert.equal(firstLine(manifest.tasks[0]), 'Find the nuclei.');
	assert.equal(firstLine(manifest.tasks[1]), '');
	// A sentence goes over a line break of the manifest, and a number keeps its point.
	assert.equal(firstLine({ description: 'Segment an image, in 2D\nor in 3D. An object is 0.5 wide.' }), 'Segment an image, in 2D or in 3D.');
	assert.equal(firstLine({ description: 'A threshold of 0.5 is the default\n\nMore text.' }), 'A threshold of 0.5 is the default');
});

test('what a task asks of its place', () => {
	assert.equal(resourceWords(null), '');
	assert.equal(resourceWords({ cpus_per_task: null, mem: null, needs_gpu: false }), '');
	assert.equal(resourceWords({ cpus_per_task: 4, mem: 8000, needs_gpu: true }), '4 CPUs · 8000 MB of memory · a GPU');
	assert.equal(resourceWords({ cpus_per_task: 1 }), '1 CPU');
});

test('what the user reads before a package is removed', () => {
	assert.equal(removeWords({ used_by: [] }).length, 2);
	assert.match(removeWords({ used_by: [{}] })[2], /^1 project uses it\. The next run/);
	assert.match(removeWords({ used_by: [{}, {}, {}] })[2], /^3 projects use it\./);
});
