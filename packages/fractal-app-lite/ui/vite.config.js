import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	build: {
		// The window of the viewer loads vizarr, which is one file of 2 MB with deck.gl
		// inside. It is a chunk of that window only.
		chunkSizeWarningLimit: 2500,
		rolldownOptions: {
			// Each file of Material UI starts with "use client", and the build says so for
			// each of the 10 000 icons: nothing here reads that word.
			onLog(level, log, handler) {
				if (log.code !== 'MODULE_LEVEL_DIRECTIVE') handler(level, log);
			}
		}
	},
	server: {
		// In development the API is the FastAPI process: `pixi run -e app serve`.
		proxy: { '/api': { target: 'http://127.0.0.1:8765', ws: true } }
	}
});
