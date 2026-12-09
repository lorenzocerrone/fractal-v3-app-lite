// The explorer builds to static files in dist/. The app serves them under /explorer/;
// the build works on any static host, so its base path is a parameter: EXPLORER_BASE,
// relative ('./') by default. VITE_ROI_VIEWER_URL is the address of the ROI viewer
// (docs/roi-viewer.md); with none, the catalogue shows no link to it.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
	base: process.env.EXPLORER_BASE ?? './',
	plugins: [react()],
	build: { outDir: 'dist' }
});
