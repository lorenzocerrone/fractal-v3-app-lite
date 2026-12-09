// The explorer builds to static files in dist/. The app serves them under /explorer/;
// the build works on any static host, so its base path is a parameter: EXPLORER_BASE,
// relative ('./') by default. VITE_ROI_VIEWER_URL is the address of the ROI viewer
// (docs/roi-viewer.md); with none, the catalogue shows no link to it.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
	base: process.env.EXPLORER_BASE ?? './',
	plugins: [react()],
	// Some dependencies of Plotly's source read Node's `global`.
	define: { global: 'globalThis' },
	build: {
		outDir: 'dist',
		// Plotly is about 2 MB before gzip, in its own chunk that the first table loads.
		chunkSizeWarningLimit: 2500,
		rolldownOptions: {
			// A directive of a dependency of Plotly that bundling drops, harmlessly.
			onwarn(warning, warn) {
				if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning);
			}
		}
	},
	worker: { format: 'es' }
});
