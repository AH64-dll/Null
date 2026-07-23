import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    setupFiles: ['./js/__tests__/setup.js'],
    include: ['./js/__tests__/**/*.test.js'],
  },
});
