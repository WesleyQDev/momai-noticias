import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const hostAlias = (name: string, file: string) => ({
  find: new RegExp(`^${name}$`),
  replacement: fileURLToPath(new URL(`./tests/helpers/${file}`, import.meta.url))
})

export default defineConfig({
  resolve: {
    // Host modules are provided by the MomAI runtime at bundle time; in tests
    // they resolve to small stubs so DOM tests can import components directly.
    alias: [
      hostAlias('momai:sdk', 'momai-sdk-stub.ts'),
      hostAlias('momai:events', 'momai-events-stub.ts')
    ]
  },
  test: {
    // Node stays the default so worker/storage/parser tests keep running in a
    // Node environment; DOM tests opt in per file with `// @vitest-environment jsdom`.
    environment: 'node',
    setupFiles: ['./tests/setup.ts']
  }
})
