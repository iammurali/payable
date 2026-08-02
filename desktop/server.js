'use strict'

const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')
const { waitForPort } = require('./util')

// Starts the Next.js server the window loads. In dev we run `next dev` (fast
// iteration); in the packaged app we run the prebuilt standalone `server.js`.
// Either way the DB connection and data dir are injected via env, so the app's
// unchanged `lib/db.ts` (PrismaPg adapter) talks to the embedded Postgres.
async function startNextServer({ appRoot, isDev, port, env, log }) {
  const childEnv = {
    ...process.env,
    ...env,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    NODE_ENV: isDev ? 'development' : 'production',
  }

  let child
  if (isDev) {
    const nextCli = require.resolve('next/dist/bin/next', { paths: [appRoot] })
    child = spawn(process.execPath, [nextCli, 'dev', '-p', String(port), '-H', '127.0.0.1'], {
      cwd: appRoot,
      env: { ...childEnv, ELECTRON_RUN_AS_NODE: '1' },
    })
  } else {
    const serverJs = path.join(appRoot, '.next', 'standalone', 'server.js')
    if (!fs.existsSync(serverJs)) throw new Error(`standalone server missing at ${serverJs}`)
    child = spawn(process.execPath, [serverJs], {
      cwd: path.dirname(serverJs),
      env: { ...childEnv, ELECTRON_RUN_AS_NODE: '1' },
    })
  }

  child.stdout.on('data', (d) => log(`[next] ${d.toString().trim()}`))
  child.stderr.on('data', (d) => log(`[next:err] ${d.toString().trim()}`))
  child.on('exit', (code) => log(`[next] exited ${code}`))

  await waitForPort(port, { timeoutMs: isDev ? 120000 : 45000 })
  return child
}

module.exports = { startNextServer }
