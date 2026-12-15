// The look of the explorers is the one of the app: explorer.css starts with the
// variables of fractal-app-lite/ui/src/app.css, and the plots read them from the page.
// These tests read the three files as text: a change of the palette of the app that
// leaves the explorers behind fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

const here = import.meta.dirname;
const read = (path) => readFileSync(resolve(here, path), 'utf8');
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const APP = noComments(read('../../fractal-app-lite/ui/src/app.css'));
const EXPLORER = noComments(read('explorer.css'));
const PLOTS = read('lib/plots/index.js');

/** The first block of a selector: the text between its braces. */
function block(css, selector) {
	const start = css.search(new RegExp(`(^|\\})\\s*${selector}\\s*\\{`));
	assert.notEqual(start, -1, `no rule for ${selector}`);
	const open = css.indexOf('{', start);
	return css.slice(open + 1, css.indexOf('}', open));
}

/** The declarations of a block: `[property, value]`, the value with single spaces. */
const declarations = (text) => [...text.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map(([, name, value]) => [name, value.trim().replace(/\s+/g, ' ')]);

/** The variables of a block: `{ '--ink': '#1d2432' }`. */
const variables = (text) => Object.fromEntries(declarations(text).filter(([name]) => name.startsWith('--')));

const app = variables(block(APP, ':root'));
const explorer = variables(block(EXPLORER, ':root'));

const HEX = /#[0-9a-f]{3,8}\b/gi;
const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^)]*\)/gi;
// The names of colours that a style sheet is likely to hold. `transparent` is no colour.
const NAMED = /\b(?:white|black|red|green|blue|yellow|orange|purple|pink|brown|grey|gray|silver|navy|teal|aqua|cyan|magenta|maroon|olive|lime|fuchsia|gold|coral|crimson|indigo|violet|tomato|salmon|khaki|beige|ivory|tan)\b/gi;
/** The colours that a text holds: in hex, as a function, by name. */
const colours = (text) => [...(text.match(HEX) ?? []), ...(text.match(FUNCTION) ?? []), ...(text.match(NAMED) ?? [])];

test('a variable of the explorers has the value it has in the app', () => {
	for (const [name, value] of Object.entries(explorer)) {
		assert.ok(name in app, `${name} is no variable of app.css`);
		assert.equal(value, app[name], `${name} is ${value} in explorer.css and ${app[name]} in app.css`);
	}
});

test('the explorers have the variables of the look: neutrals, petrol, coral, states, text and radii', () => {
	const wanted = [
		...['page', 'card', 'line', 'edge', 'band', 'ink', 'ink-2', 'muted'],
		...['accent', 'accent-soft', 'main'],
		...['ok', 'ok-soft', 'warn', 'warn-soft', 'refuse', 'refuse-soft'],
		...['text-xs', 'text-sm', 'text-md', 'text-lg'],
		...['radius-sm', 'radius', 'radius-lg']
	];
	for (const name of wanted) assert.ok(`--${name}` in explorer, `explorer.css has no --${name}`);
});

test('the type of the explorers is the one of the body of the app', () => {
	const font = declarations(block(APP, 'body')).find(([name]) => name === 'font')?.[1];
	assert.ok(font, 'the body of app.css has no font');
	// `13px/1.45 system-ui, …`: the families come after the size.
	const families = font.replace(/^\S+\s+/, '');
	assert.equal(Object.fromEntries(declarations(block(EXPLORER, ':root')))['font-family'], families);
});

test('the style sheet holds no colour but the variables', () => {
	const root = block(EXPLORER, ':root');
	const rules = EXPLORER.replace(root, '');
	const found = declarations(rules).flatMap(([name, value]) => colours(value).map((colour) => `${name}: ${colour}`));
	assert.deepEqual(found, []);
	// And each variable that a rule uses is one of the file.
	for (const [, name] of EXPLORER.matchAll(/var\((--[\w-]+)/g)) assert.ok(name in explorer, `${name} is used and not set`);
});

test('the plots hold no colour but the ones of the categories: the rest is read from the page', () => {
	const categories = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
	const missing = '#9aa1ab';
	// A ring has no fill: black with no opacity, which paints nothing.
	const noFill = 'rgba(0,0,0,0)';
	const code = PLOTS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
	assert.deepEqual(colours(code).sort(), [...categories, missing, noFill].sort());
	// And each variable that the plots read is one of the style sheet.
	const reads = [...code.matchAll(/read\('(--[\w-]+)'\)/g)].map(([, name]) => name);
	assert.ok(reads.length > 0, 'the plots read no variable');
	for (const name of reads) assert.ok(name in explorer, `the plots read ${name}, which explorer.css does not set`);
});
