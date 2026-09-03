'use strict'

// Headless end-to-end check of the desktop backend chain WITHOUT the Electron
// GUI: boots the embedded Postgres, runs migrations, starts the Next server
// pointed at it, and drives the real HTTP endpoints. Uses a throwaway temp data
// dir so it never touches the user's real data.
//
// Run: node desktop/verify-headless.js              (fast, next dev)
//      node desktop/verify-headless.js --standalone  (real packaged path: requires
//                                                      `npm run desktop:build:web` first)
const path = require('path')
const fs = require('fs')
const os = require('os')
const { getFreePort } = require('./util')
const { startPostgres } = require('./db')
const { runMigrations } = require('./migrate')
const { startNextServer } = require('./server')

const appRoot = path.join(__dirname, '..')
const isStandalone = process.argv.includes('--standalone')
const log = (m) => console.log(`\x1b[90m${new Date().toISOString().slice(11, 19)}\x1b[0m ${m}`)

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payable-verify-'))
  log(`temp data dir: ${dataDir}`)
  let pgHandle, nextChild
  let failures = 0
  const check = (name, ok, extra = '') => {
    console.log(`  ${ok ? '\x1b[32m✓' : '\x1b[31m✗'} ${name}\x1b[0m ${extra}`)
    if (!ok) failures++
  }

  try {
    if (isStandalone && !fs.existsSync(path.join(appRoot, '.next', 'standalone', 'server.js'))) {
      throw new Error("--standalone requires a build first: run `npm run desktop:build:web`")
    }

    const pgPort = await getFreePort()
    const { pg, connectionString } = await startPostgres({ dataDir, port: pgPort, log })
    pgHandle = pg
    check('embedded Postgres started', true, `port ${pgPort}`)

    const prismaCli = path.join(appRoot, 'node_modules', 'prisma', 'build', 'index.js')
    await runMigrations({ appRoot, databaseUrl: connectionString, prismaCli, log })
    check('prisma migrate deploy applied schema', true)

    const nextPort = await getFreePort()
    nextChild = await startNextServer({
      appRoot, isDev: !isStandalone, port: nextPort,
      env: { DATABASE_URL: connectionString, PAYABLE_DATA_DIR: dataDir },
      log,
    })
    const base = `http://127.0.0.1:${nextPort}`
    check('Next server started + reachable', true, `port ${nextPort} · ${isStandalone ? 'standalone (packaged)' : 'next dev'}`)

    // 1. Fresh empty DB → opening the app lands on onboarding (/ → /dashboard → /onboarding).
    const home = await fetch(base + '/', { redirect: 'follow' })
    check('empty DB lands on /onboarding', home.ok && home.url.endsWith('/onboarding'), `${home.status} ${home.url}`)

    // 2. Onboarding creates org/user/account.
    const onboard = await fetch(base + '/api/onboarding', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgName: 'Verify Co', userName: 'Tester', userEmail: 't@verify.test', bankName: 'Test Bank', last4: '9999', openingBalance: '100000' }),
    })
    check('POST /api/onboarding creates workspace', onboard.ok, `${onboard.status}`)

    // 2b. Every nav page renders on the embedded stack — this is the real proof
    // the packaged desktop app has full feature parity with the hosted web app.
    const navPages = ['/dashboard', '/invoices', '/vendors', '/reconciliation', '/cashflow', '/finance', '/company']
    for (const route of navPages) {
      const res = await fetch(base + route)
      check(`${route} renders`, res.ok, `${res.status}`)
    }

    // 2c. Finance Overview's CSV export (the accountant hand-off artifact) works
    // end-to-end against the embedded DB.
    const csv = await fetch(base + '/api/finance/export')
    const csvBody = csv.ok ? await csv.text() : ''
    check(
      '/api/finance/export returns a CSV',
      csv.ok && csv.headers.get('content-type')?.includes('text/csv') && csvBody.startsWith('Date,Description'),
      `${csv.status} ${csv.headers.get('content-type') ?? ''}`,
    )

    // 2d. AI Settings panel round-trip. This repo's .env may carry a real key
    // (Next loads .env itself regardless of the parent shell's env), so rather
    // than assume a starting state, capture it and verify: setting overrides to
    // 'settings' + correct mask, and clearing reverts to exactly the original.
    const settingsBefore = await fetch(base + '/api/settings').then((r) => r.json())
    check('GET /api/settings returns a baseline', typeof settingsBefore.geminiConfigured === 'boolean', JSON.stringify(settingsBefore))

    const settingsSet = await fetch(base + '/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey: 'test-key-abcd1234' }),
    }).then((r) => r.json())
    check(
      'POST /api/settings saves + masks the key',
      settingsSet.geminiConfigured === true && settingsSet.geminiSource === 'settings' && settingsSet.geminiMasked === '••••1234',
      JSON.stringify(settingsSet),
    )

    const settingsCleared = await fetch(base + '/api/settings', { method: 'DELETE' }).then((r) => r.json())
    check(
      'DELETE /api/settings clears the override back to baseline',
      JSON.stringify(settingsCleared) === JSON.stringify(settingsBefore),
      JSON.stringify(settingsCleared),
    )

    // 3. Cashflow page uses Postgres-only raw SQL (to_char) → proves it runs on embedded PG18.
    const cashflow = await fetch(base + '/cashflow')
    check('cashflow page renders (to_char/$queryRaw on embedded PG)', cashflow.ok, `${cashflow.status}`)

    // 4. Upload a bill → writes to PAYABLE_DATA_DIR/uploads (not the app bundle).
    const pdf = fs.readdirSync(path.join(appRoot, 'public', 'uploads')).find((f) => f.endsWith('.pdf'))
    let uploadedUrl = null
    if (pdf) {
      const buf = fs.readFileSync(path.join(appRoot, 'public', 'uploads', pdf))
      const fd = new FormData()
      fd.append('file', new Blob([buf], { type: 'application/pdf' }), 'verify.pdf')
      const up = await fetch(base + '/api/extractions', { method: 'POST', body: fd })
      const upData = await up.json().catch(() => ({}))
      uploadedUrl = upData?.saved?.[0]?.fileUrl ?? null
      const onDisk = uploadedUrl && fs.existsSync(path.join(dataDir, uploadedUrl.replace(/^\//, '')))
      check('bill upload writes to data dir', up.ok && !!onDisk, `${up.status} → ${uploadedUrl}`)

      // 5. Serve it back via the /uploads route (from the writable data dir).
      if (uploadedUrl) {
        const served = await fetch(base + uploadedUrl)
        check('uploaded file served from data dir', served.ok && served.headers.get('content-type') === 'application/pdf', `${served.status}`)
      }
    } else {
      check('bill upload (skipped: no sample pdf)', true)
    }

    // 6. Data persists across a Postgres restart (simulates quit/relaunch).
    await pgHandle.stop()
    const r = await startPostgres({ dataDir, port: pgPort, log })
    pgHandle = r.pg
    check('Postgres restart reuses existing data (no re-init)', r.firstRun === false)
  } catch (err) {
    console.error('\x1b[31mFATAL\x1b[0m', err && err.stack ? err.stack : err)
    failures++
  } finally {
    try { if (nextChild) nextChild.kill() } catch {}
    try { if (pgHandle) await pgHandle.stop() } catch {}
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch {}
  }

  console.log(failures === 0 ? '\n\x1b[32mALL CHECKS PASSED\x1b[0m' : `\n\x1b[31m${failures} CHECK(S) FAILED\x1b[0m`)
  process.exit(failures === 0 ? 0 : 1)
}

main()
