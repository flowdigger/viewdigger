// import { defineConfig } from "vitest/config";
// import react from "@vitejs/plugin-react";
//
// export default defineConfig({
//   plugins: [react()],
//   test: { environment: "node", testTimeout: 60000 },
// });

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [
    react(),
    viteSingleFile()
  ],
  build: {
    minify: 'oxc',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000
  }
});