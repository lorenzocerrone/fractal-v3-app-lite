// A layered drawing of a graph that has no cycle (Sugiyama): the ranks go down the
// page, or to the right, an edge that spans more ranks passes through a lane of its
// own, the order inside a rank cuts the crossings, and each node sits near the mean
// of the nodes that it links to. Pure functions, with tests for `node --test`. The
// graphs of a workflow have tens of nodes: the simple, quadratic steps are fast
// enough.

// `row`: from a rank to the next, down the page. `channel`: the room between two
// ranks, to the right. `direction`: 'down' or 'right'.
const DEFAULTS = { width: 118, height: 30, lane: 14, gap: 12, row: 56, channel: 48, margin: 8, direction: 'down' };

/** The edges with no cycle: each edge that closes one is left out. A depth-first
 * walk, from the nodes in the order of the input, leaves out each edge that goes
 * back to a node on its path. */
function acyclic(ids, edges) {
	const after = new Map(ids.map((id) => [id, []]));
	for (const edge of edges) after.get(edge.from).push(edge);
	const state = new Map(); // 1: on the path; 2: done
	const back = new Set();
	for (const start of ids) {
		if (state.has(start)) continue;
		state.set(start, 1);
		const stack = [[start, 0]];
		while (stack.length) {
			const top = stack.at(-1);
			const edge = after.get(top[0])[top[1]++];
			if (!edge) {
				state.set(top[0], 2);
				stack.pop();
			} else if (state.get(edge.to) === 1) back.add(edge);
			else if (!state.has(edge.to)) {
				state.set(edge.to, 1);
				stack.push([edge.to, 0]);
			}
		}
	}
	return edges.filter((edge) => !back.has(edge));
}

/** The rank of each node: one more than the highest rank of the nodes that it
 * takes from. The edges have no cycle. */
function ranks(ids, edges) {
	const before = new Map(ids.map((id) => [id, []]));
	const after = new Map(ids.map((id) => [id, []]));
	for (const edge of edges) {
		before.get(edge.to).push(edge.from);
		after.get(edge.from).push(edge.to);
	}
	const waits = new Map(ids.map((id) => [id, before.get(id).length]));
	const rank = new Map();
	const ready = ids.filter((id) => waits.get(id) === 0);
	while (ready.length) {
		const id = ready.shift();
		rank.set(id, Math.max(-1, ...before.get(id).map((one) => rank.get(one))) + 1);
		for (const next of after.get(id)) {
			waits.set(next, waits.get(next) - 1);
			if (waits.get(next) === 0) ready.push(next);
		}
	}
	return rank;
}

/** The crossings between two neighbour ranks, with the order of each. */
function crossings(upper, lower, links) {
	const at = new Map(lower.map((id, index) => [id, index]));
	const pairs = [];
	for (const [index, id] of upper.entries()) {
		for (const to of links.get(id)) if (at.has(to)) pairs.push([index, at.get(to)]);
	}
	let count = 0;
	for (let i = 0; i < pairs.length; i++) {
		for (let j = i + 1; j < pairs.length; j++) {
			const [a, b] = pairs[i];
			const [c, d] = pairs[j];
			if ((a - c) * (b - d) < 0) count++;
		}
	}
	return count;
}

const totalCrossings = (layers, down) =>
	layers.slice(1).reduce((sum, layer, index) => sum + crossings(layers[index], layer, down), 0);

/** Each layer ordered by the mean place of the nodes in the layer before (or after,
 * going up), a few times both ways: the order with the fewest crossings. */
function order(layers, down, up) {
	let best = layers.map((layer) => [...layer]);
	let fewest = totalCrossings(best, down);
	const current = best.map((layer) => [...layer]);
	const sortBy = (layer, neighbours, other) => {
		const at = new Map(other.map((id, index) => [id, index]));
		const key = new Map(
			layer.map((id, index) => {
				const places = neighbours.get(id).filter((one) => at.has(one)).map((one) => at.get(one));
				return [id, places.length ? places.reduce((a, b) => a + b, 0) / places.length : index];
			})
		);
		// Stable: the ties keep their order.
		layer.sort((a, b) => key.get(a) - key.get(b));
	};
	for (let round = 0; round < 12 && fewest > 0; round++) {
		for (let r = 1; r < current.length; r++) sortBy(current[r], up, current[r - 1]);
		for (let r = current.length - 2; r >= 0; r--) sortBy(current[r], down, current[r + 1]);
		const count = totalCrossings(current, down);
		if (count < fewest) {
			fewest = count;
			best = current.map((layer) => [...layer]);
		}
	}
	return best;
}

/** The centres nearest to `wanted`, in their order, with at least `space[i]`
 * between centre i and centre i + 1: least squares with the weights `weight`, by
 * pooling the neighbours that would cross (isotonic regression). */
function spread(wanted, space, weight = wanted.map(() => 1)) {
	const offset = [0];
	for (let i = 1; i < wanted.length; i++) offset.push(offset[i - 1] + space[i - 1]);
	const blocks = [];
	for (const [i, value] of wanted.entries()) {
		blocks.push({ sum: weight[i] * (value - offset[i]), weight: weight[i], count: 1 });
		while (blocks.length > 1) {
			const last = blocks.at(-1);
			const prior = blocks.at(-2);
			if (prior.sum / prior.weight <= last.sum / last.weight) break;
			prior.sum += last.sum;
			prior.weight += last.weight;
			prior.count += last.count;
			blocks.pop();
		}
	}
	const centres = [];
	for (const block of blocks) {
		for (let k = 0; k < block.count; k++) centres.push(block.sum / block.weight + offset[centres.length]);
	}
	return centres;
}

/**
 * A drawing of the graph of `nodes` ({ id, ... }) and `edges` ({ from, to }), with
 * the sizes of `options` (see DEFAULTS). Gives each node with x and y (its top
 * left), each edge with `path` (an SVG path, from the bottom of `from` to the top
 * of `to`; to the right, from the right side of `from` to the left side of `to`)
 * and `end` (its last point, [x, y]), and the width and the height of the drawing.
 * An edge that names an unknown node, or that closes a cycle, is left out.
 *
 * To the right is not the drawing down turned by a quarter: the ranks are a box
 * and a channel apart, and a node takes its height across them, not its width.
 */
export function layout(nodes, edges, options = {}) {
	const size = { ...DEFAULTS, ...options };
	if (!nodes.length) return { nodes: [], edges: [], width: 2 * size.margin, height: 2 * size.margin };
	// Below, "across" is along a rank and "along" from a rank to the next: x and y
	// down the page, y and x to the right. `side`: the size of a node across;
	// `depth`: its size along; `step`: from a rank to the next.
	const right = size.direction === 'right';
	const side = right ? size.height : size.width;
	const depth = right ? size.width : size.height;
	const step = right ? size.width + size.channel : size.row;
	const ids = nodes.map((node) => node.id);
	const known = new Set(ids);
	const seen = new Set();
	edges = edges.filter((edge) => {
		const key = `${edge.from}\n${edge.to}`;
		if (!known.has(edge.from) || !known.has(edge.to) || edge.from === edge.to || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	edges = acyclic(ids, edges);
	const rank = ranks(ids, edges);

	// The lanes: an edge that spans more ranks than one gets a dummy in each rank
	// between its ends. `width`: the size of each across.
	const width = new Map(ids.map((id) => [id, side]));
	const down = new Map(ids.map((id) => [id, []]));
	const up = new Map(ids.map((id) => [id, []]));
	const chains = edges.map((edge) => {
		const chain = [edge.from];
		for (let r = rank.get(edge.from) + 1; r < rank.get(edge.to); r++) {
			const dummy = `\u0000${edge.from}\u0000${edge.to}\u0000${r}`;
			rank.set(dummy, r);
			width.set(dummy, size.lane);
			down.set(dummy, []);
			up.set(dummy, []);
			chain.push(dummy);
		}
		chain.push(edge.to);
		for (let i = 1; i < chain.length; i++) {
			down.get(chain[i - 1]).push(chain[i]);
			up.get(chain[i]).push(chain[i - 1]);
		}
		return { edge, chain };
	});

	const layers = [];
	for (const [id, r] of rank) (layers[r] ??= []).push(id);
	const ordered = order(layers, down, up);

	// The places across: packed first, then each node pulled to the mean of its
	// neighbours, a rank at a time, down and up, a few times.
	const centre = new Map();
	for (const layer of ordered) {
		let x = 0;
		for (const id of layer) {
			centre.set(id, x + width.get(id) / 2);
			x += width.get(id) + size.gap;
		}
	}
	// A lane pulls harder on the lane next to it, so that a long edge runs straight.
	const pull = (a, b) => (width.get(a) === size.lane ? 2 : 1) * (width.get(b) === size.lane ? 4 : 1);
	// The lanes of a long edge also pull on each other, so the nodes make room for
	// the edge to run straight.
	const chainOf = new Map();
	for (const { chain } of chains) {
		const lanes = chain.slice(1, -1);
		if (lanes.length > 1) for (const id of lanes) chainOf.set(id, lanes);
	}
	const settle = (layer) => {
		const wanted = layer.map((id) => {
			let sum = 0;
			let weight = 0;
			for (const one of chainOf.get(id) || []) {
				sum += 4 * centre.get(one);
				weight += 4;
			}
			for (const one of [...up.get(id), ...down.get(id)]) {
				sum += pull(id, one) * centre.get(one);
				weight += pull(id, one);
			}
			return weight ? sum / weight : centre.get(id);
		});
		const space = layer.slice(1).map((id, i) => (width.get(layer[i]) + width.get(id)) / 2 + size.gap);
		const weight = layer.map((id) => (chainOf.has(id) ? 8 : 1));
		for (const [i, x] of spread(wanted, space, weight).entries()) centre.set(layer[i], x);
	};
	for (let round = 0; round < 8; round++) {
		for (const layer of ordered) settle(layer);
		for (const layer of [...ordered].reverse()) settle(layer);
	}
	// A long edge runs straight: its lanes at one place. Where its neighbours leave
	// room, in line with the node before it or with the node after it (a bend less),
	// else at the mean of its lanes; where they do not, they move aside, in their
	// order, and the lanes that run straight already move the least.
	const index = new Map();
	for (const layer of ordered) for (const [i, id] of layer.entries()) index.set(id, [layer, i]);
	const room = (id) => {
		const [layer, i] = index.get(id);
		const half = size.lane / 2 + size.gap;
		const before = layer[i - 1];
		const after = layer[i + 1];
		return [
			before === undefined ? -Infinity : centre.get(before) + width.get(before) / 2 + half,
			after === undefined ? Infinity : centre.get(after) - width.get(after) / 2 - half
		];
	};
	const straight = new Set();
	const straighten = (chain) => {
		const lanes = chain.slice(1, -1);
		let low = -Infinity;
		let high = Infinity;
		for (const id of lanes) {
			const [a, b] = room(id);
			low = Math.max(low, a);
			high = Math.min(high, b);
		}
		const mean = lanes.reduce((sum, id) => sum + centre.get(id), 0) / lanes.length;
		if (low <= high) {
			const ends = [centre.get(chain[0]), centre.get(chain.at(-1))].filter((x) => x >= low && x <= high);
			const x = ends.length
				? ends.reduce((best, one) => (Math.abs(one - mean) < Math.abs(best - mean) ? one : best))
				: Math.min(high, Math.max(low, mean));
			for (const id of lanes) centre.set(id, x);
		} else {
			for (const id of lanes) {
				const [layer] = index.get(id);
				const wanted = layer.map((one) => (one === id ? mean : centre.get(one)));
				const weight = layer.map((one) => (one === id ? 1000 : straight.has(one) ? 100 : 1));
				const space = layer.slice(1).map((one, i) => (width.get(layer[i]) + width.get(one)) / 2 + size.gap);
				for (const [i, x] of spread(wanted, space, weight).entries()) centre.set(layer[i], x);
			}
		}
		for (const id of lanes) straight.add(id);
	};
	const long = chains
		.map(({ chain }) => chain)
		.filter((chain) => chain.length > 2)
		.sort((one, two) => two.length - one.length);
	for (let round = 0; round < 3; round++) for (const chain of long) straighten(chain);

	const low = Math.min(...[...centre].map(([id, x]) => x - width.get(id) / 2));
	const high = Math.max(...[...centre].map(([id, x]) => x + width.get(id) / 2));
	// The centre of a node across, and the start of its rank along; a point by the two.
	const acrossOf = (id) => centre.get(id) - low + size.margin;
	const alongOf = (id) => rank.get(id) * step + size.margin;
	const point = (across, along) => (right ? `${along},${across}` : `${across},${along}`);

	// The ends of the edges of a node spread along its side, in the order of the
	// nodes at their other ends.
	const ports = (links, pick) => {
		const found = new Map();
		for (const id of ids) {
			const list = links.get(id).toSorted((a, b) => centre.get(a) - centre.get(b));
			const apart = list.length > 1 ? Math.min(14, (side * 0.6) / (list.length - 1)) : 0;
			for (const [i, other] of list.entries()) {
				found.set(pick(id, other), acrossOf(id) + (i - (list.length - 1) / 2) * apart);
			}
		}
		return found;
	};
	const outPort = ports(down, (id, next) => `${id}\n${next}`);
	const inPort = ports(up, (id, prior) => `${prior}\n${id}`);

	// From (a1, b1) to (a2, b2), across and along: it leaves and it arrives along.
	const curve = (a1, b1, a2, b2) => {
		const middle = (b1 + b2) / 2;
		return `C${point(a1, middle)} ${point(a2, middle)} ${point(a2, b2)}`;
	};
	const paths = chains.map(({ edge, chain }) => {
		const first = chain[0];
		const last = chain.at(-1);
		let a = outPort.get(`${first}\n${chain[1]}`);
		let b = alongOf(first) + depth;
		let path = `M${point(a, b)}`;
		for (const dummy of chain.slice(1, -1)) {
			const da = acrossOf(dummy);
			path += ` ${curve(a, b, da, alongOf(dummy))} L${point(da, alongOf(dummy) + depth)}`;
			a = da;
			b = alongOf(dummy) + depth;
		}
		const to = [inPort.get(`${chain.at(-2)}\n${last}`), alongOf(last)];
		path += ` ${curve(a, b, ...to)}`;
		return { ...edge, path, end: right ? [to[1], to[0]] : to };
	});

	const across = high - low + 2 * size.margin;
	const along = layers.length * step - (step - depth) + 2 * size.margin;
	return {
		nodes: nodes.map((node) => {
			const a = acrossOf(node.id) - side / 2;
			const b = alongOf(node.id);
			return { ...node, x: right ? b : a, y: right ? a : b };
		}),
		edges: paths,
		width: right ? along : across,
		height: right ? across : along
	};
}
