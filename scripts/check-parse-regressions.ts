import { PrismaClient } from '../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { parseDescription } from '../lib/parseDescription'
import { payeeKey } from '../lib/payees'
import 'dotenv/config'

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function main() {
  const txns = await prisma.bankTransaction.findMany({ include: { payee: true } })
  let same = 0
  let changed = 0
  let gained = 0
  let lost = 0
  const changes = new Map<string, number>()
  for (const t of txns) {
    const key = payeeKey(parseDescription(t.description))
    const oldKey = t.payee?.key ?? null
    if (key === oldKey) same++
    else if (oldKey === null && key !== null) gained++
    else if (oldKey !== null && key === null) {
      lost++
      changes.set(`LOST ${oldKey}`, (changes.get(`LOST ${oldKey}`) ?? 0) + 1)
    } else {
      changed++
      changes.set(`${oldKey} -> ${key}`, (changes.get(`${oldKey} -> ${key}`) ?? 0) + 1)
    }
  }
  console.log({ total: txns.length, same, gained, changed, lost })
  for (const [k, v] of changes) console.log(v, k)
  await prisma.$disconnect()
}
main()
