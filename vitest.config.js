import { defineConfig } from 'vitest/config';

// Tests use their own database, which is emptied each run. It must end in "_test".
export default defineConfig({
  test: {
    env: { NODE_ENV: 'test', MONGODB_URI: process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/paisaguide_test' },
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
