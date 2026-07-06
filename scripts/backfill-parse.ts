import { PrismaClient } from '../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { parseDescription } from '../lib/parseDescription'
import { autoCategory } from '../lib/categorize'
import { payeeKey } from '../lib/payees'
import 'dotenv/config'

// Re-parses transactions that have no payee (narration formats the parser
// didn't understand at ingestion time) and links/creates payees for them.
// Idempotent: only touches rows where payee_id is null.
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function main() {
  const txns = await prisma.bankTransaction.findMany({ where: { payeeId: null } })
  console.log(`${txns.length} transactions without a payee`)

  const orgIds = [...new Set(txns.map((t) => t.orgId))]
  const payees = new Map(
    (await prisma.payee.findMany({ where: { orgId: { in: orgIds } } })).map((p) => [`${p.orgId}:${p.key}`, p])
  )

  let linked = 0
  let created = 0
  let updatedOnly = 0
  for (const txn of txns) {
    const parsed = parseDescription(txn.description)
    const category = autoCategory(txn.direction as 'debit' | 'credit', parsed, txn.description)
    const key = payeeKey(parsed)

    let payee = key ? payees.get(`${txn.orgId}:${key}`) ?? null : null
    if (key && !payee) {
      payee = await prisma.payee.create({
        data: { orgId: txn.orgId, key, name: parsed.partyName ?? key, upiId: parsed.partyUpiId, category },
      })
      payees.set(`${txn.orgId}:${key}`, payee)
      created++
    }

    await prisma.bankTransaction.update({
      where: { id: txn.id },
      data: {
        payeeId: payee?.id ?? null,
        txnType: parsed.txnType,
        partyName: parsed.partyName,
        partyUpiId: parsed.partyUpiId,
        autoCategory: category,
      },
    })
    if (payee) linked++
    else updatedOnly++
  }

  console.log({ linked, newPayees: created, reparsedWithoutPayee: updatedOnly })
  await prisma.$disconnect()
}

main()
