'use strict'

const { app, BrowserWindow, dialog, shell, ipcMain } = require('electron')
const path = require('path')
const fs = require('fs')
const { getFreePort } = require('./util')
const { startPostgres } = require('./db')
const { runMigrations } = require('./migrate')
const { startNextServer } = require('./server')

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

// Prefer a key from user settings (packaged app); otherwise leave it to the
// Next server's own .env (dev). Never inject an empty value — an empty env var
// would shadow the .env key.
function geminiKey(dataDir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'))
    if (s.geminiApiKey) return String(s.geminiApiKey)
  } catch {}
  return process.env.GEMINI_API_KEY || undefined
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

    const env = { DATABASE_URL: connectionString, PAYABLE_DATA_DIR: dataDir }
    const key = geminiKey(dataDir)
    if (key) env.GEMINI_API_KEY = key

    const nextPort = await getFreePort()
    nextChild = await startNextServer({ appRoot, isDev, port: nextPort, env, log })
    log(`Next ready on ${nextPort}`)

    await win.loadURL(`http://127.0.0.1:${nextPort}`)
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
