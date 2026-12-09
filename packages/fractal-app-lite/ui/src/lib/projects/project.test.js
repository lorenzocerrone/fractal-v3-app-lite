// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	workflowLine,
	nodeLine,
	missingPackages,
	sorted,
	matches,
	nameOf,
	inside,
	parentOf,
	crumbs,
	planWords,
	ago,
	projectOf
} from './project.js';

test('the size of a workflow and of a dataset in words', () => {
	assert.equal(workflowLine({ steps: 4, scans: 1, packages: [] }), '4 steps · 1 scan');
	assert.equal(workflowLine({ steps: 1, scans: 0, packages: [] }), '1 step');
	assert.equal(workflowLine({ steps: 0, scans: 0, packages: [] }), 'no step yet');
	assert.equal(workflowLine(undefined), 'no step yet');
	const by_type = { collection: 1, table: 12, image: 8, well: 2, plate: 1, auxiliary: 8, mesh: 3 };
	assert.equal(nodeLine({ total: 35, by_type }), '1 plate · 2 wells · 8 images · 12 tables · 3 meshs');
	assert.equal(nodeLine({ total: 1, by_type: { collection: 1 } }), 'no data yet');
	assert.equal(nodeLine(undefined), 'no data yet');
});

test('the task packages that are not registered', () => {
	const packages = [
		{ package: 'a', version: '1', registered: true },
		{ package: 'b', version: '2', registered: false }
	];
	assert.deepEqual(missingPackages({ packages }), [packages[1]]);
	assert.deepEqual(missingPackages(undefined), []);
});

test('the project that the user opened last comes first', () => {
	const projects = [
		{ name: 'b', project: { title: 'Beta', created: '2026-12-01T10:00:00Z', opened: null } },
		{ name: 'a', project: { title: 'alpha', created: '2026-12-02T10:00:00Z', opened: null } },
		{ name: 'c', project: { title: 'Gamma', created: '2026-11-01T10:00:00Z', opened: '2026-12-03T10:00:00Z' } },
		{ name: 'old', project: { title: 'old', created: null, opened: null } }
	];
	assert.deepEqual(sorted(projects).map((one) => one.name), ['c', 'a', 'b', 'old']);
	assert.deepEqual(sorted(projects, 'name').map((one) => one.name), ['a', 'b', 'c', 'old']);
	assert.equal(projects[0].name, 'b'); // the list of the caller stays as it is
});

test('a filter on what a person reads of a project', () => {
	const one = { name: 'plate-12', folder: '/data/screens/p12', project: { title: 'Plate 12', description: 'DAPI and GFP' } };
	assert.ok(matches(one, ''));
	assert.ok(matches(one, 'plate dapi'));
	assert.ok(matches(one, 'SCREENS'));
	assert.ok(!matches(one, 'plate 13'));
});

test('a name for the dataset of a title, as the server makes it', () => {
	assert.equal(nameOf('Plate 12, DAPI / GFP'), 'Plate-12-DAPI-GFP');
	assert.equal(nameOf('  screen_2026.12  '), 'screen_2026.12');
	assert.equal(nameOf('../..'), 'project');
	assert.equal(nameOf('é è'), 'project');
	assert.equal(nameOf('x'.repeat(300)).length, 64);
});

test('the folders of a path', () => {
	assert.equal(inside('/data/screens', 'p12'), '/data/screens/p12');
	assert.equal(inside('/data/screens/', 'p12'), '/data/screens/p12');
	assert.equal(inside('/', 'p12'), '/p12');
	assert.equal(parentOf('/data/screens/p12'), '/data/screens');
	assert.equal(parentOf('/data/'), '/');
	assert.equal(parentOf('/'), null);
	assert.deepEqual(crumbs('/data/screens'), [
		{ name: '/', path: '/' },
		{ name: 'data', path: '/data' },
		{ name: 'screens', path: '/data/screens' }
	]);
	assert.deepEqual(crumbs('/'), [{ name: '/', path: '/' }]);
});

test('what a new project does with its folder', () => {
	assert.equal(planWords({ state: 'new', folder: '/d/p' }), 'Creates the folder /d/p');
	assert.equal(planWords({ state: 'empty', folder: '/d/p' }), 'Uses the empty folder /d/p');
	assert.equal(planWords({ state: 'dataset', folder: '/d/p' }), 'Opens the dataset that is in /d/p');
	assert.match(planWords({ state: 'content', folder: '/d/p', entries: 3 }), /beside the 3 entries that it holds/);
	assert.match(planWords({ state: 'content', folder: '/d/p', entries: 1 }), /beside the 1 entry that it holds/);
	assert.equal(planWords({ state: null, folder: 'x' }), '');
	assert.equal(planWords(null), '');
});

test('a time as a person says it', () => {
	const now = Date.parse('2026-12-09T12:00:00Z');
	assert.equal(ago('2026-12-09T11:59:40Z', now), 'now');
	assert.equal(ago('2026-12-09T11:55:00Z', now), '5 min ago');
	assert.equal(ago('2026-12-09T09:00:00Z', now), '3 h ago');
	assert.equal(ago('2026-12-08T09:00:00Z', now), '1 day ago');
	assert.equal(ago('2026-12-01T09:00:00Z', now), '8 days ago');
	assert.equal(ago(null, now), '');
	assert.notEqual(ago('2026-10-01T09:00:00Z', now), '');
});

test('a file for a new project: a project, or a workflow alone', () => {
	const project = { format: 'fractal-lite-project/1', title: 'T', workflow: { steps: [] } };
	assert.equal(projectOf(project), project);
	assert.deepEqual(projectOf({ steps: [], scans: [] }), {
		format: 'fractal-lite-project/1',
		workflow: { steps: [], scans: [] }
	});
	for (const other of [null, [], 'text', {}, { format: 'other/1', steps: [] }, { steps: 'x' }]) {
		assert.throws(() => projectOf(other), /no project and no workflow/);
	}
});
