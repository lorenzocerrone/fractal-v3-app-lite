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

/**
 * The declarations of a text: `[property, value]`, the value with single spaces. A value
 * ends at `;` or at the `}` of its block: the last one of a block may have no `;`.
 */
const declarations = (text) => [...text.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map(([, name, value]) => [name, value.trim().replace(/\s+/g, ' ')]);

/** The variables of a block: `{ '--ink': '#1d2432' }`. */
const variables = (text) => Object.fromEntries(declarations(text).filter(([name]) => name.startsWith('--')));

const app = variables(block(APP, ':root'));
const explorer = variables(block(EXPLORER, ':root'));

const HEX = /#[0-9a-f]{3,8}\b/gi;
const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi;
// The names of the colours of CSS, all of them: `steelblue` is no `blue` with a word
// before it. `transparent` and `currentcolor` are no colour of a palette.
const NAMES =
	'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue ' +
	'chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey ' +
	'darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray ' +
	'darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen ' +
	'fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
	'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen ' +
	'lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
	'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
	'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
	'olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
	'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
	'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
	'yellow yellowgreen';
const NAMED = new RegExp(`\\b(?:${NAMES.split(' ').join('|')})\\b`, 'gi');
/** The colours that a text holds: in hex, as a function, by name. The name of a variable is no colour. */
function colours(text) {
	const plain = text.replace(/var\(--[\w-]+/g, 'var(');
	return [...(plain.match(HEX) ?? []), ...(plain.match(FUNCTION) ?? []), ...(plain.match(NAMED) ?? [])];
}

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
	// Every declaration of the file, the ones of `:root` too, but the variables themselves.
	const found = declarations(EXPLORER)
		.filter(([name]) => !name.startsWith('--'))
		.flatMap(([name, value]) => colours(value).map((colour) => `${name}: ${colour}`));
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
