import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Node stays the default so worker/storage/parser tests keep running in a
    // Node environment; DOM tests opt in per file with `// @vitest-environment jsdom`.
    environment: 'node',
    setupFiles: ['./tests/setup.ts']
  }
})
