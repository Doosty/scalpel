import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      '@renderer': resolve(import.meta.dirname, 'src/renderer/src'),
      '@main': resolve(import.meta.dirname, 'src/main'),
      '@platform': resolve(import.meta.dirname, 'packages/platform/src'),
      '@scalpel/platform/linux': resolve(import.meta.dirname, 'packages/platform/src/linux/index.ts'),
      '#platform-impl': resolve(import.meta.dirname, 'packages/platform/src/testing/platform-impl.ts'),
      '#main-platform': resolve(import.meta.dirname, 'src/main/platform-runtime/linux.ts'),
    },
  },
  test: {
    globals: true,
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'scripts/**/*.test.mjs',
      'packages/platform/src/**/*.test.ts',
      'packages/stream-contract/src/**/*.test.ts',
      'packages/stream-viewer/src/**/*.test.ts',
      'packages/stream-viewer/src/**/*.test.tsx',
    ],
    exclude: ['node_modules', 'out', 'dist'],
    passWithNoTests: true,
    environmentMatchGlobs: [
      ['src/renderer/**/*.test.tsx', 'jsdom'],
      ['src/**/*.test.ts', 'node'],
      ['scripts/**/*.test.mjs', 'node'],
    ],
    setupFiles: ['src/renderer/test-setup.ts'],
  },
  assetsInclude: ['**/*.png', '**/*.jpg', '**/*.svg'],
})
