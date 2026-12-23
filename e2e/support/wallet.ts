// The site's development-only test wallet (frontend/src/session/wallet/testWallet.ts)
// is left out of production builds, which is right. So the suite bundles that
// same file and injects it into each page, as an installed wallet would be.
import path from 'node:path'
import { buildSync } from 'esbuild'
import { ROOT } from './env.ts'

let script: string | null = null

export function testWalletScript(): string {
  if (script) return script
  const [result] = buildSync({
    stdin: {
      contents: `import { registerTestWallet } from './testWallet'
        if (location.protocol.startsWith('http')) registerTestWallet().catch((e) => console.warn('[e2e] test wallet:', e))`,
      resolveDir: path.join(ROOT, 'frontend/src/session/wallet'),
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    write: false,
    alias: { '@wallet-standard/app': path.join(import.meta.dirname, 'wallet-registry.ts'), '@shared': path.join(ROOT, 'shared') },
    nodePaths: [path.join(ROOT, 'frontend/node_modules')],
  }).outputFiles
  return (script = result.text)
}
