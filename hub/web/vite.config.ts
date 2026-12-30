import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync } from 'node:zlib'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite-plus'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Writes a `.br` next to every text file of the build: the server sends it as it is. */
const brotli = (dir: string): void => {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name)
    if (statSync(file).isDirectory()) brotli(file)
    else if (/\.(?:js|css|html|svg|webmanifest)$/u.test(name)) {
      writeFileSync(`${file}.br`, brotliCompressSync(readFileSync(file)))
    }
  }
}

export default defineConfig({
  plugins: [vue(), { name: 'brotli', apply: 'build', closeBundle: () => brotli(at('./dist')) }],
  resolve: {
    // "~" is the dashboard at the root: its pure helpers (utils/, types/) are shared until it goes.
    alias: { '@': at('./src'), '~': at('../..') },
  },
  define: { 'import.meta.dev': 'false' },
  // The page's Content-Security-Policy allows no inline script or data: font.
  build: { target: 'es2022', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: {
    proxy: { '^/(api|r/[^/]+/(api|live))': 'http://localhost:8080' },
    fs: { allow: [at('../..')] },
  },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
  fmt: {
    singleQuote: true,
    semi: false,
    printWidth: 100,
    ignorePatterns: ['dist/**', 'src/ui/icons.ts'],
  },
  lint: {
    plugins: ['typescript', 'vue'],
    categories: { correctness: 'error', suspicious: 'error', perf: 'error' },
    rules: { 'no-await-in-loop': 'off', 'typescript/no-unsafe-type-assertion': 'off' },
    ignorePatterns: ['dist'],
    options: { typeAware: true, typeCheck: true },
  },
})
