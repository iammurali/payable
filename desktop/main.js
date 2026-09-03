'use strict'

const { app, BrowserWindow, dialog, shell, ipcMain } = require('electron')
const path = require('path')
const fs = require('fs')
const { getFreePort } = require('./util')
const { startPostgres } = require('./db')
const { runMigrations } = require('./migrate')
const { startNextServer } = require('./server')
const { initAutoUpdater } = require('./updater')

app.setName('Payable')

const isDev = !app.isPackaged
// In dev the app tree (node_modules, prisma/, .next) is the parent of desktop/.
// In the packaged app the standalone build + prisma ship under resources/.
const appRoot = isDev ? path.join(__dirname, '..') : path.join(process.resourcesPath)

// A second instance on the same data dir would corrupt Postgres.
if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let pgHandle = null
let nextChild = null
let win = null
let quitting = false
let logStream = null
let updater = null

function makeLogger(dataDir) {
  const logDir = path.join(dataDir, 'logs')
  fs.mkdirSync(logDir, { recursive: true })
  logStream = fs.createWriteStream(path.join(logDir, 'main.log'), { flags: 'a' })
  return (msg) => {
    const line = `${new Date().toISOString()} ${msg}`
    try { logStream.write(line + '\n') } catch {}
    console.log(line)
  }
}

async function boot() {
  const dataDir = app.getPath('userData')
  const log = makeLogger(dataDir)
  log(`Booting Payable (dev=${isDev}) · data=${dataDir}`)

  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    show: true,
    backgroundColor: '#f7f7f8',
    title: 'Payable',
    // In dev this points at the source PNG (the packaged app instead gets its
    // icon from electron-builder's mac/win `icon:` config, baked into the
    // bundle/exe itself) — without this, dev mode shows Electron's generic
    // default icon in the Dock/taskbar.
    icon: path.join(appRoot, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  await win.loadFile(path.join(__dirname, 'splash.html'))

  try {
    const pgPort = await getFreePort()
    const { pg, connectionString } = await startPostgres({ dataDir, port: pgPort, log })
    pgHandle = pg
    log(`Postgres ready on ${pgPort}`)

    // Dev: migrations live at appRoot/prisma; packaged: inside the standalone bundle.
    const migrationsDir = isDev
      ? path.join(appRoot, 'prisma', 'migrations')
      : path.join(appRoot, '.next', 'standalone', 'prisma', 'migrations')
    await runMigrations({ appRoot, migrationsDir, databaseUrl: connectionString, log })
    log('Migrations applied')

    // The Gemini key itself is NOT injected here — lib/settings.ts reads it
    // straight from PAYABLE_DATA_DIR/settings.json (or falls back to env) inside
    // the Next process on every call, so the Settings panel can change it live
    // without restarting the app.
    const env = { DATABASE_URL: connectionString, PAYABLE_DATA_DIR: dataDir }

    const nextPort = await getFreePort()
    nextChild = await startNextServer({ appRoot, isDev, port: nextPort, env, log })
    log(`Next ready on ${nextPort}`)

    await win.loadURL(`http://127.0.0.1:${nextPort}`)

    // OTA updates — only in packaged builds. In dev there's no signed feed to
    // check against and electron-updater expects a dev-app-update.yml it
    // would otherwise complain about.
    if (!isDev) {
      updater = initAutoUpdater({ log, win })
    }
  } catch (err) {
    log(`BOOT FAILED: ${err && err.stack ? err.stack : err}`)
    // Stop children BEFORE the modal dialog — it blocks until dismissed, and a
    // user force-quitting at that point would orphan the postgres process.
    await shutdown()
    dialog.showErrorBox(
      'Payable could not start',
      `${err && err.message ? err.message : err}\n\nLogs: ${path.join(dataDir, 'logs', 'main.log')}`,
    )
    app.exit(1)
  }
}

async function shutdown() {
  try { if (nextChild) nextChild.kill() } catch {}
  try { if (pgHandle) await pgHandle.stop() } catch {}
  try { if (logStream) logStream.end() } catch {}
}

ipcMain.handle('app:version', () => app.getVersion())
ipcMain.handle('app:reveal-data', () => shell.openPath(app.getPath('userData')))
ipcMain.handle('update:check-now', async () => {
  if (!updater) return { ok: false, reason: isDev ? 'dev-mode' : 'not-ready' }
  await updater.checkNow()
  return { ok: true }
})

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus() }
})

app.on('window-all-closed', () => app.quit())

// Stop the DB cleanly before the process exits (avoids corruption / stale locks).
app.on('before-quit', (e) => {
  if (quitting) return
  quitting = true
  e.preventDefault()
  shutdown().finally(() => app.exit(0))
})

app.whenReady().then(boot)
