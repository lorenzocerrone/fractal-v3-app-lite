import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueText } from './notes.js';

test('a value beside a parameter', () => {
	assert.equal(valueText(1200), '1200');
	assert.equal(valueText('nuclei'), 'nuclei');
	assert.equal(valueText(null), 'none');
	assert.equal(valueText(true), 'true');
	assert.equal(valueText({ label: 'DAPI' }), '{"label":"DAPI"}');
});
