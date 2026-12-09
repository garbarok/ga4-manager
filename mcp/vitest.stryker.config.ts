import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config'

// Stryker copies mcp/ into a sandbox, so tests that read files from the repo
// root (README.md, testdata/, the ga4 binary) cannot run there.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: ['src/cli/contract.test.ts', 'src/cli/executor.test.ts', 'src/registry.test.ts'],
    },
  }),
)
