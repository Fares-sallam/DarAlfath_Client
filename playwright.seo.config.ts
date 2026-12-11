import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/storefront',
  testMatch: 'seo-edge.spec.ts',
  workers: 1,
  retries: 0,
  reporter: 'line',
});
