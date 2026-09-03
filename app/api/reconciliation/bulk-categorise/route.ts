import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { isValidCategory, labelFor } from '@/lib/categories'
import { auditorBlocked } from '@/lib/auth-guard'

// Confirms one category across many payees (and/or payee-less transactions) in a
// single write with one audit event — the "save all refunds at once" action.
export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { category, payeeIds, txnIds } = body as {
      category: string
      payeeIds?: string[]
      txnIds?: string[]
    }

    if (!category || !isValidCategory(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }
    const payees = Array.isArray(payeeIds) ? payeeIds.filter(Boolean) : []
    const txns = Array.isArray(txnIds) ? txnIds.filter(Boolean) : []
    if (payees.length === 0 && txns.length === 0) {
      return NextResponse.json({ error: 'Nothing to categorise' }, { status: 400 })
    }

    const result = await prisma.$transaction(async (tx) => {
      let payeeCount = 0
      let txnCount = 0

      if (payees.length > 0) {
        const r = await tx.payee.updateMany({
          where: { id: { in: payees }, orgId: org.id },
          data: { category, categoryConfirmed: true },
        })
        payeeCount = r.count
        // Also stamp the per-txn category on those payees' pending debits so the
        // reconciliation aggregates match immediately.
        const t = await tx.bankTransaction.updateMany({
          where: {
            orgId: org.id,
            direction: 'debit',
            payeeId: { in: payees },
            matchState: { in: ['unmatched', 'searching', 'suggested'] },
          },
          data: { category },
        })
        txnCount += t.count
      }

      if (txns.length > 0) {
        const r = await tx.bankTransaction.updateMany({
          where: { id: { in: txns }, orgId: org.id },
          data: { category },
        })
        txnCount += r.count
      }

      const n = payeeCount || txnCount
      const unit = payeeCount ? 'payee' : 'transaction'
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'bank',
          entityType: 'payee',
          message: `Bulk categorised ${n} ${unit}${n !== 1 ? 's' : ''} as ${labelFor(category)}`,
        },
      })

      return { payeeCount, txnCount }
    })

    return NextResponse.json({ success: true, ...result })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
