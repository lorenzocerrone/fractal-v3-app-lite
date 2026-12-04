import adapter from '@sveltejs/adapter-static';

/** The UI is a single page: FastAPI serves the build as static files. */
export default {
	kit: {
		adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html' })
	}
};
