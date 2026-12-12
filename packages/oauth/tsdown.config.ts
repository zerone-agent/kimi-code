import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['./src/index.ts', './src/device.ts', './src/provider-credential.ts', './src/zerone-router.ts'],
  format: ['esm'],
  dts: true,
  outDir: 'dist',
  clean: true,
});
