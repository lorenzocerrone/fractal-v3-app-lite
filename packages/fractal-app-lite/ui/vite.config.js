import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	// The largest parts are the codecs of Zarr (zstd, blosc), each one a file that
	// the viewer loads when an array needs it. No page loads them at its start.
	build: { chunkSizeWarningLimit: 800 },
	server: {
		// In development the API is the FastAPI process: `pixi run -e app serve`.
		proxy: { '/api': { target: 'http://127.0.0.1:8765', ws: true } }
	}
});
