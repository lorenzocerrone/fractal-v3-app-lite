// Build vizarr, the viewer that the page opens in a window of its own.
//
// npm has only a version of vizarr from 2021, which reads Zarr v2. So this takes
// the source of vizarr at one commit, applies `fractal.patch`, builds it as its
// own page, and puts the result in `static/vizarr`, which the build of the UI
// copies beside the application. Nothing of vizarr is in this repository.
//
// Run with `pixi run -e app build-vizarr`. It needs git and the network one time:
// a second run with the same commit and the same patch does nothing.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPOSITORY = 'https://github.com/hms-dbmi/vizarr.git';
const COMMIT = 'be7ccc260e848a2829873c8746f32b4f43599435'; // main, 2026-04-16
const PNPM = 'pnpm@9.5.0'; // the one that the lock file of vizarr names

const here = import.meta.dirname;
const ui = resolve(here, '..');
const patch = join(here, 'fractal.patch');
const out = join(ui, 'static', 'vizarr');
const served = join(ui, 'build', 'vizarr');
const stamp = JSON.stringify({
	commit: COMMIT,
	patch: createHash('sha256').update(readFileSync(patch)).digest('hex')
});

const built = (folder) => existsSync(join(folder, 'BUILD.json')) && readFileSync(join(folder, 'BUILD.json'), 'utf-8') === stamp;

// A UI that is built already gets the viewer too, with no second build of the UI.
function serve() {
	if (!existsSync(join(ui, 'build', 'index.html')) || built(served)) return;
	rmSync(served, { recursive: true, force: true });
	cpSync(out, served, { recursive: true });
}

if (built(out)) {
	serve();
	console.log(`vizarr ${COMMIT.slice(0, 8)} is built: ${out}`);
	process.exit(0);
}

const source = mkdtempSync(join(tmpdir(), 'fractal-vizarr-'));
const run = (command, args) => execFileSync(command, args, { cwd: source, stdio: ['ignore', 'inherit', 'inherit'] });
try {
	console.log(`vizarr ${COMMIT.slice(0, 8)}: the source`);
	run('git', ['init', '-q']);
	run('git', ['remote', 'add', 'origin', REPOSITORY]);
	run('git', ['fetch', '-q', '--depth', '1', 'origin', COMMIT]);
	run('git', ['checkout', '-q', 'FETCH_HEAD']);
	run('git', ['apply', patch]);
	console.log('vizarr: its packages, as its lock file names them, with no install script');
	run('npx', ['--yes', PNPM, 'install', '--frozen-lockfile', '--ignore-scripts']);
	console.log('vizarr: the build');
	run('npx', ['--yes', PNPM, 'exec', 'vite', 'build', '--sourcemap', 'false']);

	// The page, its programs and its licence. Not the pictures of the project.
	const dist = join(source, 'dist');
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });
	for (const name of readdirSync(dist)) {
		if (name.endsWith('.js') || name === 'index.html' || name === 'LICENSE') cpSync(join(dist, name), join(out, name));
	}
	writeFileSync(join(out, 'BUILD.json'), stamp);
	serve();
	console.log(`vizarr ${COMMIT.slice(0, 8)} is built: ${out}`);
} finally {
	rmSync(source, { recursive: true, force: true });
}
