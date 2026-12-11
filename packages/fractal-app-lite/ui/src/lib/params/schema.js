// The parameters of a task, from its JSON Schema: which widget each one takes, its
// limits, its unit, and whether a value is its default. Pure, with tests for
// `node --test`.

/**
 * The schema of a property with its `$ref` followed: the definition, with what the
 * property says beside the `$ref` (its default, its description) on top. `root` is the
 * schema that holds `$defs`. A `$ref` that is not in `root` stays as it is.
 */
export function resolve(property, root) {
	let seen = 0;
	let found = property || {};
	while (found.$ref && seen++ < 16) {
		const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(found.$ref);
		const target = match && root?.[match[1]]?.[match[2]];
		if (!target) return found;
		const { $ref, ...beside } = found;
		found = { ...target, ...beside };
	}
	return found;
}

const isNull = (one) => one?.type === 'null';

/**
 * A property in the shape that a widget takes. An `anyOf` (or `oneOf`) of one type
 * and `null` is that type with `nullable`: its widget is the widget of the type, and
 * an empty field is "none". The title, default and description of the outer
 * property are kept.
 */
export function shape(property, root) {
	const resolved = resolve(property, root);
	const options = resolved.anyOf || resolved.oneOf;
	if (Array.isArray(options) && options.length === 2 && options.some(isNull)) {
		const { anyOf, oneOf, ...outer } = resolved;
		const inner = resolve(options.find((one) => !isNull(one)), root);
		return { ...inner, ...outer, nullable: true };
	}
	if (Array.isArray(resolved.type) && resolved.type.length === 2 && resolved.type.includes('null')) {
		return { ...resolved, type: resolved.type.find((one) => one !== 'null'), nullable: true };
	}
	return resolved;
}

// A short enum is a segmented control; a longer one is a select.
export const SHORT_ENUM = 5;

const lower = (property) => property.minimum ?? property.exclusiveMinimum;
const upper = (property) => property.maximum ?? property.exclusiveMaximum;
const bounded = (property) => typeof lower(property) === 'number' && typeof upper(property) === 'number';

/**
 * The widget of a property in its shape: `boolean`, `segmented`, `select`, `slider`
 * (a number with a minimum and a maximum), `number`, `string`, `group` (an object
 * with properties), or `json` for anything else.
 */
export function widgetOf(property) {
	if (Array.isArray(property.enum)) {
		const options = property.enum.filter((one) => one !== null);
		return options.length <= SHORT_ENUM && options.every((one) => String(one).length <= 16) ? 'segmented' : 'select';
	}
	if (property.type === 'boolean') return 'boolean';
	if (property.type === 'number' || property.type === 'integer') return bounded(property) ? 'slider' : 'number';
	if (property.type === 'string') return 'string';
	if (property.type === 'object' && property.properties && Object.keys(property.properties).length) return 'group';
	return 'json';
}

/** The range of a slider: its ends, inside the exclusive limits, and its step. */
export function range(property) {
	const integer = property.type === 'integer';
	const span = upper(property) - lower(property);
	const step = integer ? 1 : niceStep(span / 100);
	const min = property.minimum ?? property.exclusiveMinimum + step;
	const max = property.maximum ?? property.exclusiveMaximum - step;
	return { min, max, step };
}

function niceStep(raw) {
	if (!(raw > 0)) return 1;
	const power = 10 ** Math.floor(Math.log10(raw));
	const digit = raw / power;
	return (digit < 2 ? 1 : digit < 5 ? 2 : 5) * power;
}

/** The limits of a number or of a text, as the schema gives them. */
export const LIMITS = [
	['minimum', '≥'],
	['exclusiveMinimum', '>'],
	['maximum', '≤'],
	['exclusiveMaximum', '<'],
	['minLength', 'length ≥'],
	['maxLength', 'length ≤']
];

/** The limits in words: "> 0 · < 1". */
export const limits = (property) =>
	LIMITS.filter(([key]) => typeof property[key] === 'number')
		.map(([key, sign]) => `${sign} ${property[key]}`)
		.join(' · ');

/** The limits as attributes, for a test: `data-exclusive-maximum="1"`. */
export const limitKeys = (property) =>
	Object.fromEntries(
		LIMITS.filter(([key]) => typeof property[key] === 'number').map(([key]) => [
			`data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
			property[key]
		])
	);

/** The limit that a value breaks, in words ("> 0"), or ''. */
export function broken(value, property) {
	if (typeof value === 'number') {
		const tests = {
			minimum: (limit) => value >= limit,
			exclusiveMinimum: (limit) => value > limit,
			maximum: (limit) => value <= limit,
			exclusiveMaximum: (limit) => value < limit
		};
		for (const [key, sign] of LIMITS) {
			if (tests[key] && typeof property[key] === 'number' && !tests[key](property[key])) return `${sign} ${property[key]}`;
		}
		if (property.type === 'integer' && !Number.isInteger(value)) return 'a whole number';
	}
	if (typeof value === 'string') {
		if (typeof property.minLength === 'number' && value.length < property.minLength) return `length ≥ ${property.minLength}`;
		if (typeof property.maxLength === 'number' && value.length > property.maxLength) return `length ≤ ${property.maxLength}`;
	}
	return '';
}

/** The unit of a property, when its schema has one (`unit`, or `x-unit`). */
export const unitOf = (property) => property.unit ?? property['x-unit'] ?? '';

/** Two JSON values are the same. */
export function same(a, b) {
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	return keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

/**
 * A value that the user gave and that is not the default: the field has a dot and
 * "reset". A value that is not given is the default; a parameter with no default
 * (a required one) has nothing to go back to.
 */
export const changed = (value, property) =>
	value !== undefined && Object.hasOwn(property, 'default') && !same(value, property.default);
