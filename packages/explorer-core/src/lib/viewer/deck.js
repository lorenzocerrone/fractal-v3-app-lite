// A copy of packages/fractal-app-lite/ui/src/lib/viewer/vizarr/deck.js: the deck.gl of
// the viewer of the explorer, which draws the box of an object over vizarr. Keep the two
// in step, and read them again with a new vizarr.
//
// The deck.gl of the window: a plugin takes its layers from this file.
//
// vizarr carries its own copy of deck.gl and of luma.gl inside its file, and
// gives none of it out. So a layer of the window comes from a second copy, the one
// of `package.json`, in the same versions. vizarr draws such a layer on its own
// `Deck`, and two things go wrong with no help:
//
// - Only a `Deck` tells the shaders of its copy about the hooks of deck.gl
//   (`DECKGL_FILTER_COLOR` and the others). The copy of the window has no `Deck`,
//   so a layer of it does not compile: "Vertex shader is not compiled". The call
//   of `getShaderAssembler` below is what a `Deck` would do.
// - A layer asks `value instanceof Buffer` to tell a buffer of the GPU from a
//   constant. The buffer comes from the device of vizarr, so it is a `Buffer` of
//   the other copy, and the answer is no: the layer then draws its shape at one
//   point. Each such class of luma.gl says its name (`Symbol.toStringTag`), and
//   below a thing with that name counts as one of the class.
//
// Both are for deck.gl 9.0 and luma.gl 9.0, the versions inside
// `@biongff/vizarr` 1.5.0: read this again with a new vizarr.
// The app's `tests/viewer.spec.js` draws a rectangle through it and looks at its pixels.
import { getShaderAssembler } from '@deck.gl/core';
import { Buffer, Sampler, Texture, TextureView } from '@luma.gl/core';

getShaderAssembler();

for (const [name, kind] of Object.entries({ Buffer, Sampler, Texture, TextureView })) {
	Object.defineProperty(kind, Symbol.hasInstance, {
		value: (thing) => typeof thing === 'object' && thing !== null && thing[Symbol.toStringTag] === name
	});
}

export * from '@deck.gl/layers';
