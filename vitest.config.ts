import { defineConfig } from 'vitest/config';
import { assetManifest } from './plugins/assetManifest.ts';

export default defineConfig({
  // The screens import the list of image files this provides.
  plugins: [assetManifest()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
