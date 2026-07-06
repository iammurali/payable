import { PrismaClient } from '../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import 'dotenv/config'
import * as readline from 'node:readline/promises'

// Physical table names from schema.prisma @@map — TRUNCATE ... CASCADE handles FK order
const TABLES = [
  'org',
  'app_user',
  'vendor',
  'vendor_bank_account',
  'invoice',
  'company_bank_account',
  'bank_statement',
  'payee',
  'bank_transaction',
  'match_suggestion',
  'payment',
  'audit_event',
  'invoice_extraction',
]

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]']

async function main() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    console.error('DATABASE_URL is not set')
    process.exit(1)
  }

  const url = new URL(connectionString)
  if (!LOCAL_HOSTS.includes(url.hostname)) {
    console.error(`Refusing to clear non-local database (host: ${url.hostname})`)
    process.exit(1)
  }
  const dbName = url.pathname.replace(/^\//, '')

  const adapter = new PrismaPg({ connectionString })
  const prisma = new PrismaClient({ adapter })

  try {
    console.log(`Database: ${dbName} @ ${url.hostname}\n`)
    let total = 0
    for (const table of TABLES) {
      const [{ count }] = await prisma.$queryRawUnsafe<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM "${table}"`
      )
      total += count
      console.log(`  ${table.padEnd(22)} ${count}`)
    }
    console.log(`\nTotal: ${total} rows across ${TABLES.length} tables`)

    if (total === 0) {
      console.log('Database is already empty, nothing to do.')
      return
    }

    if (!process.argv.includes('--yes')) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
      const answer = await rl.question(
        `\nThis permanently deletes ALL rows (including real statement data). Type the database name ("${dbName}") to confirm: `
      )
      rl.close()
      if (answer.trim() !== dbName) {
        console.log('Aborted, nothing was deleted.')
        return
      }
    }

    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`
    )
    console.log('\nAll tables cleared. Run `npm run db:seed` to load fresh seed data.')
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
