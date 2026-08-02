'use strict'

const path = require('path')
const fs = require('fs')

// Boots an embedded PostgreSQL cluster living entirely inside the app's data
// directory. Returns a handle plus the connection string the Next server and
// Prisma will use. embedded-postgres is ESM-only, so it's loaded dynamically.
async function startPostgres({ dataDir, port, log }) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres')

  const pgDataDir = path.join(dataDir, 'pgdata')
  const user = 'payable'
  const password = 'payable' // loopback-only; the port is bound to 127.0.0.1
  const dbName = 'payable'

  const firstRun = !fs.existsSync(path.join(pgDataDir, 'PG_VERSION'))
  const pg = new EmbeddedPostgres({
    databaseDir: pgDataDir,
    user,
    password,
    port,
    persistent: true,
    onLog: (m) => log(`[pg] ${m}`),
    onError: (m) => log(`[pg:err] ${m}`),
  })

  if (firstRun) {
    log('Initialising database (first launch)…')
    await pg.initialise()
  }

  // Recover from an unclean shutdown: a stale postmaster.pid left by a crash
  // makes start() fail even though no server is running. Remove it and retry.
  const pidFile = path.join(pgDataDir, 'postmaster.pid')
  try {
    await pg.start()
  } catch (err) {
    if (fs.existsSync(pidFile)) {
      log('Clearing stale postmaster.pid and retrying…')
      fs.rmSync(pidFile, { force: true })
      await pg.start()
    } else {
      throw err
    }
  }

  if (firstRun) {
    await pg.createDatabase(dbName)
  }

  const connectionString = `postgresql://${user}:${password}@127.0.0.1:${port}/${dbName}`
  return { pg, connectionString, firstRun }
}

module.exports = { startPostgres }
