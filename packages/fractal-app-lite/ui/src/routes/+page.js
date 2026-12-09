// The first page of the application is the list of the projects.
import { redirect } from '@sveltejs/kit';

export function load() {
	redirect(307, '/projects');
}
