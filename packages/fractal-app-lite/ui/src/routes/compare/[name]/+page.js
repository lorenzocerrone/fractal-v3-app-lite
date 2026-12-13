// The comparisons are in the workspace of the project since the centre shows one
// (step 9 of the plan of the centre pane): an address of the page of before, that
// someone kept, answers with the workspace, on the comparison of its `id`, or on the
// history, which lists them.
import { redirect } from '@sveltejs/kit';
import { compareAddress } from '$lib/compare/comparison.js';

export function load({ params, url }) {
	redirect(307, compareAddress(params.name, url.searchParams.get('id')));
}
