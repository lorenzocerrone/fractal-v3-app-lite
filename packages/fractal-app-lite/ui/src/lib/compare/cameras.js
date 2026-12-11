// The cameras of the viewers of one page, which move together: the comparison of
// two labels shows the same place of the same image in each viewer. Pure, with
// tests for `node --test`.
//
// A viewer holds its own camera, `{ target: [x, y], zoom }`. It tells each camera
// that it comes to (`moved`): after a move of the person, after a camera that the
// page gave it, and after the one that it picks when its image is there. And it
// takes a camera from the page (`join`). With no rule, two such viewers push each
// other: A moves, the page gives its camera to B, and B tells that camera back a
// moment later, when A is further already; the page would then give the old camera
// to A, and A would jump back under the hand of the person.
//
// The rules:
// 1. A camera that the page gave to a viewer, and that the viewer tells back, is no
//    move: it goes to no other viewer. The page waits for that answer only until
//    the person moves the viewer: a viewer does not tell back each camera, and a
//    camera that the page still waited for would hide a true move to the same
//    place, so that the other viewer stays behind.
// 2. The first camera that a viewer tells is the camera of all.
// 3. After it, the camera of all is the one of the viewer that the person acts in
//    (`lead`): each other viewer is given it.
// 4. A viewer that does not lead and comes to a camera of its own, as when its
//    image is there after the others, is given the camera of all again.
// 5. The first camera that a viewer tells after it came (`join`) is the one that it
//    picks for its image, and no move of the person, even when the person pressed
//    in it while it loaded: the viewer is given the camera of all again.

const NEAR = 1e-9;
const MOST_WAITING = 64; // the cameras that a viewer was given and did not tell back yet

const copy = ({ target, zoom }) => ({ target: [target[0], target[1]], zoom });

/** Whether two cameras show the same place. */
export function sameCamera(one, other) {
	if (!one || !other) return false;
	return (
		Math.abs(one.target[0] - other.target[0]) <= NEAR &&
		Math.abs(one.target[1] - other.target[1]) <= NEAR &&
		Math.abs(one.zoom - other.zoom) <= NEAR
	);
}

/** The cameras of the viewers of a page, which a name tells apart (`a`, `b`). */
export function together() {
	const moves = new Map(); // by side: the function that moves its viewer
	const given = new Map(); // by side: the cameras that it was given and did not tell back yet
	const fresh = new Set(); // the sides that came and told no camera yet
	let camera = null; // the camera of all
	let leader = null; // the side that the person acts in

	function give(side) {
		const move = moves.get(side);
		if (!move || !camera) return;
		const waits = given.get(side);
		waits.push(camera);
		if (waits.length > MOST_WAITING) waits.shift();
		move(copy(camera)); // a new object each time: a viewer takes a camera by what it is, not by its numbers
	}

	return {
		/** The camera of all, or null before the first one. */
		camera: () => camera && copy(camera),

		/** The side that leads, or null before the person acted in a viewer. */
		leader: () => leader,

		/**
		 * The viewer of `side` is there, and `move(camera)` moves it: it is given the
		 * camera of all, now and at each change. It does not lead: the person did not
		 * act in it yet, so a viewer that loads again comes back to the camera of all.
		 * Answers the function that says that the viewer is gone.
		 */
		join(side, move) {
			moves.set(side, move);
			given.set(side, []);
			fresh.add(side);
			if (leader === side) leader = null;
			give(side);
			return () => {
				if (moves.get(side) !== move) return;
				moves.delete(side);
				given.delete(side);
				fresh.delete(side);
			};
		},

		/** The person acts in the viewer of `side`: it leads until they act in another one. */
		lead(side) {
			leader = side;
		},

		/** The viewer of `side` tells the camera that it came to. */
		moved(side, view) {
			const told = copy(view);
			const waits = given.get(side) ?? [];
			const first = fresh.delete(side);
			// The last one that is the same: a viewer that was given one camera two
			// times tells it one time.
			const at = waits.findLastIndex((one) => sameCamera(one, told));
			if (at >= 0) {
				// The answer to a camera of the page, and to each one before it: a viewer
				// that was given three cameras in one breath tells only the last one.
				waits.splice(0, at + 1);
				return;
			}
			if (sameCamera(told, camera)) return;
			if (camera && (first || side !== leader)) {
				give(side);
				return;
			}
			// A move of the person, or the first camera of all. The viewer moved on from
			// each camera that it was given before: the page waits for none of them.
			waits.length = 0;
			camera = told;
			for (const other of moves.keys()) if (other !== side) give(other);
		}
	};
}
