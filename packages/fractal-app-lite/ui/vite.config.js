import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	server: {
		// In development the API is the FastAPI process: `pixi run -e app serve`.
		proxy: { '/api': { target: 'http://127.0.0.1:8765', ws: true } }
	}
});
