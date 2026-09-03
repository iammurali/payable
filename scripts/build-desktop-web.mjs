// Builds the Next.js app in standalone mode and assembles a self-contained
// bundle the Electron app ships: `.next/standalone/server.js` plus the static
// assets, public dir, and prisma schema/migrations it needs at runtime. Same
// recipe as deploy/deploy.sh, kept in JS so it's cross-platform (Windows too).
import { execSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const run = (cmd) => execSync(cmd, { cwd: appRoot, stdio: 'inherit' })
const standalone = path.join(appRoot, '.next', 'standalone')

console.log('==> next build (standalone)')
rmSync(standalone, { recursive: true, force: true })
run('npx next build')

if (!existsSync(path.join(standalone, 'server.js'))) {
  console.error("No .next/standalone/server.js — is output:'standalone' set in next.config.ts?")
  process.exit(1)
}

console.log('==> assembling standalone bundle (static + public + prisma)')
// The standalone server.js does NOT include these by default.
cpSync(path.join(appRoot, '.next', 'static'), path.join(standalone, '.next', 'static'), { recursive: true })
if (existsSync(path.join(appRoot, 'public'))) {
  cpSync(path.join(appRoot, 'public'), path.join(standalone, 'public'), { recursive: true })
}
// prisma/ ships so the packaged migrator can read migration SQL at runtime.
cpSync(path.join(appRoot, 'prisma'), path.join(standalone, 'prisma'), { recursive: true })

// Next's output tracing follows static imports, but pdf-parse loads pdfjs-dist's
// worker via a dynamic runtime path — the tracer misses it, so PDF invoice
// extraction silently degrades (falls back with no text) in the packaged app.
// Copy it in by hand, matching pdfjs-dist's own relative layout.
const pdfWorkerSrc = path.join(appRoot, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs')
const pdfWorkerDest = path.join(standalone, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs')
if (existsSync(pdfWorkerSrc)) {
  cpSync(pdfWorkerSrc, pdfWorkerDest)
  console.log('==> copied pdfjs-dist worker (pdf.worker.mjs) into standalone bundle')
} else {
  console.warn('==> WARNING: pdfjs-dist worker not found at ' + pdfWorkerSrc + ' — PDF text extraction will fail in the packaged app')
}

console.log('==> standalone bundle ready at .next/standalone/')
