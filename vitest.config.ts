import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
    testTimeout: 30_000,
    // Password hashing at production cost (about a third of a second) would make every test that signs in slow.
    env: { PASSWORD_SCRYPT_LOG_N: '13' },
    // Each file boots its own in-memory Postgres and runs the migrations in its first beforeEach; under a full parallel
    // run that cold start can take longer than the 10 s default.
    hookTimeout: 30_000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
});
