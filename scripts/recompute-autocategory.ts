import { PrismaClient } from '../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { parseDescription } from '../lib/parseDescription'
import { autoCategory } from '../lib/categorize'
import 'dotenv/config'

// Recomputes the auto_category suggestion for every transaction (it is derived
// data — user overrides in `category` and confirmed payee rules are untouched).
// Also refreshes the unconfirmed suggestion on payees whose seed was wrong.
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function main() {
  const txns = await prisma.bankTransaction.findMany({ include: { payee: true } })
  let txnUpdates = 0
  const payeeSuggestion = new Map<string, string>()

  for (const txn of txns) {
    const cat = autoCategory(txn.direction as 'debit' | 'credit', parseDescription(txn.description), txn.description)
    if (cat !== txn.autoCategory) {
      await prisma.bankTransaction.update({ where: { id: txn.id }, data: { autoCategory: cat } })
      txnUpdates++
    }
    if (txn.payee && !txn.payee.categoryConfirmed) payeeSuggestion.set(txn.payee.id, cat)
  }

  let payeeUpdates = 0
  for (const [id, cat] of payeeSuggestion) {
    const p = await prisma.payee.findUnique({ where: { id } })
    if (p && !p.categoryConfirmed && p.category !== cat) {
      await prisma.payee.update({ where: { id }, data: { category: cat } })
      payeeUpdates++
    }
  }

  console.log({ txnUpdates, payeeUpdates })
  await prisma.$disconnect()
}

main()
