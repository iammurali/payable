'use strict'

const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { spawn } = require('child_process')

// Applies committed Prisma migrations against the embedded DB. Two paths:
//  - dev: the real `prisma migrate deploy` CLI (devDependency, present in repo)
//  - packaged: the CLI isn't shipped, so we apply the bundled migration .sql
//    files in order ourselves via `pg`, recording rows in `_prisma_migrations`
//    with Prisma-compatible sha256 checksums. Both paths are idempotent.
function runPrismaCli({ appRoot, prismaCli, databaseUrl, log }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: appRoot,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DATABASE_URL: databaseUrl },
    })
    child.stdout.on('data', (d) => log(`[migrate] ${d.toString().trim()}`))
    child.stderr.on('data', (d) => log(`[migrate:err] ${d.toString().trim()}`))
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`prisma migrate deploy exited ${code}`)),
    )
  })
}

const MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" varchar(36) PRIMARY KEY,
  "checksum" varchar(64) NOT NULL,
  "finished_at" timestamptz,
  "migration_name" varchar(255) NOT NULL,
  "logs" text,
  "rolled_back_at" timestamptz,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "applied_steps_count" integer NOT NULL DEFAULT 0
)`

async function applySqlMigrations({ migrationsDir, databaseUrl, log }) {
  const { Client } = require('pg')
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    await client.query(MIGRATIONS_TABLE)
    const applied = new Set(
      (await client.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL')).rows
        .map((r) => r.migration_name),
    )

    const dirs = fs.readdirSync(migrationsDir)
      .filter((d) => fs.existsSync(path.join(migrationsDir, d, 'migration.sql')))
      .sort()

    for (const name of dirs) {
      if (applied.has(name)) continue
      const sql = fs.readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8')
      const checksum = crypto.createHash('sha256').update(sql).digest('hex')
      log(`[migrate] applying ${name}`)
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count)
           VALUES ($1, $2, $3, now(), 1)`,
          [crypto.randomUUID(), checksum, name],
        )
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw new Error(`migration ${name} failed: ${err.message}`)
      }
    }
    log(`[migrate] up to date (${dirs.length} migrations)`)
  } finally {
    await client.end()
  }
}

async function runMigrations({ appRoot, migrationsDir, databaseUrl, log }) {
  const prismaCli = path.join(appRoot, 'node_modules', 'prisma', 'build', 'index.js')
  if (fs.existsSync(prismaCli)) {
    return runPrismaCli({ appRoot, prismaCli, databaseUrl, log })
  }
  return applySqlMigrations({ migrationsDir, databaseUrl, log })
}

module.exports = { runMigrations }
