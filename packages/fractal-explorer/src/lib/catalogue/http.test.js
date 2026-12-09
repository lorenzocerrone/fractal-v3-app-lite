import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReadError, fileUrl, readJson } from './http.js';

const base = 'http://127.0.0.1:51234/the-token';

test('a file is the base URL, a slash and the path, each part encoded', () => {
	assert.equal(fileUrl(`${base}/`, 'plate.zarr/A/01/zarr.json'), `${base}/plate.zarr/A/01/zarr.json`);
	assert.equal(fileUrl(base, 'a b/c#d'), `${base}/a%20b/c%23d`);
	assert.throws(() => fileUrl(base, '../other'), ReadError);
});

const answer = (status, body = '{}') => async () => new Response(status === 404 ? 'no' : body, { status });

test('a document is read', async () => {
	assert.deepEqual(await readJson(base, 'x', { fetch: answer(200, '{"a":1}') }), { a: 1 });
});

test('a missing file is an error, or null when it is optional', async () => {
	await assert.rejects(readJson(base, 'x/zarr.json', { fetch: answer(404) }), /x\/zarr.json is not in the dataset/);
	assert.equal(await readJson(base, 'x', { fetch: answer(404), optional: true }), null);
});

test('a server that cannot be reached says to open the explorer again from the app', async () => {
	const fetch = async () => {
		throw new TypeError('Failed to fetch');
	};
	await assert.rejects(readJson(base, 'x', { fetch }), /open the explorer again from there/);
});

test('a refused token and a document that is not JSON have their own texts', async () => {
	await assert.rejects(readJson(base, 'x', { fetch: answer(403) }), /403: the token may be wrong/);
	await assert.rejects(readJson(base, 'x', { fetch: answer(200, 'not json') }), /not a JSON document/);
});
