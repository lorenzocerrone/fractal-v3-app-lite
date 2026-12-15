// Which jobs of CI run for the files that a pull request changes: the rule of the
// first job of .github/workflows/ci.yml (docs/follow-ups-plan.md, section 1).
//
//   git diff --no-renames --name-only <base> <head> | node .github/ci-jobs.mjs
//   node .github/ci-jobs.mjs --all
//
// It prints one line `<job>=true` or `<job>=false` for each name of JOBS, in the shape
// of $GITHUB_OUTPUT. A job of the workflow may be several: `linux` is the Linux
// jobs, `ui` the five parts of the UI tests. macOS is not here: it never runs on a
// pull request, and always on a push.
//
// Its test is ci-jobs.test.mjs: `pixi run -e dev ci-rule`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const JOBS = ['linux', 'ui', 'explorer_app', 'explorer_plain'];

// The first rule that knows a file says which jobs it asks for. A file that no rule
// knows asks for every job: a Python package, tests/, pixi.toml, pixi.lock, .github/.
const RULES = [
	// `*.md` is a file at the root, as in the paths of a workflow: the README of a
	// package follows the rule of its package.
	[/^(docs\/|\.claude\/|[^/]+\.md$)/, []],
	// A Python file of an explorer is read by the lint and the type check of Linux too.
	[
		/^packages\/(explorer-core|fractal-explorer|ome-zarr-table-explorer)\/.*\.py$/,
		['linux', 'explorer_app', 'explorer_plain']
	],
	[/^packages\/(explorer-core|fractal-explorer|ome-zarr-table-explorer)\//, ['explorer_app', 'explorer_plain']],
	[/^packages\/fractal-app-lite\/ui\//, ['ui', 'explorer_app']],
	[/^packages\/fractal-mcp\//, ['linux']]
];

/** The jobs that a list of changed files asks for, in the order of JOBS. A mix asks
 * for the jobs of each of its parts. No file at all is a case with no rule: every job. */
export function jobsFor(files) {
	if (files.length === 0) return [...JOBS];
	const asked = new Set();
	for (const file of files) {
		const rule = RULES.find(([pattern]) => pattern.test(file));
		for (const job of rule ? rule[1] : JOBS) asked.add(job);
	}
	return JOBS.filter((job) => asked.has(job));
}

/** The lines of $GITHUB_OUTPUT for these jobs. */
export function outputOf(jobs) {
	return JOBS.map((job) => `${job}=${jobs.includes(job)}\n`).join('');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const all = process.argv.includes('--all');
	const files = all ? [] : readFileSync(0, 'utf8').split('\n').filter((line) => line !== '');
	process.stdout.write(outputOf(all ? JOBS : jobsFor(files)));
}
