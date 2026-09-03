import { prisma } from './db'
import { isResolved } from './payees'

// Reconciliation health for an org's debit transactions, mirroring lib/payees.ts:
// a debit is "resolved" once a human decision covers it — matched to an
// invoice/payment, ignored, or given a confirmed non-AP category. Raw
// matchState alone overcounts "unmatched" because most categorized spend
// (salary, shipping, fees…) never gets invoice-matched. Credits are
// informational and always auto-resolve, so they're excluded here.
//
// Shared by /finance (full breakdown) and /dashboard (headline %) so the two
// screens can never quietly disagree the way Cash Flow and Dashboard once did.
export interface ReconciliationHealth {
  totalTxns: number
  confirmedMatchCount: number
  confirmedMatchAmount: number
  resolvedOtherCount: number
  resolvedOtherAmount: number
  ignoredCount: number
  ignoredAmount: number
  needsReviewCount: number
  needsReviewAmount: number
  resolvedPct: number
}

export async function getReconciliationHealth(orgId: string): Promise<ReconciliationHealth> {
  const debits = await prisma.bankTransaction.findMany({
    where: { orgId, direction: 'debit' },
    include: { payee: true },
  })

  const health: ReconciliationHealth = {
    totalTxns: debits.length,
    confirmedMatchCount: 0,
    confirmedMatchAmount: 0,
    resolvedOtherCount: 0,
    resolvedOtherAmount: 0,
    ignoredCount: 0,
    ignoredAmount: 0,
    needsReviewCount: 0,
    needsReviewAmount: 0,
    resolvedPct: 100,
  }

  for (const txn of debits) {
    const amt = Number(txn.amount)
    if (txn.matchState === 'confirmed') {
      health.confirmedMatchCount++
      health.confirmedMatchAmount += amt
    } else if (txn.matchState === 'ignored') {
      health.ignoredCount++
      health.ignoredAmount += amt
    } else if (isResolved(txn)) {
      health.resolvedOtherCount++
      health.resolvedOtherAmount += amt
    } else {
      health.needsReviewCount++
      health.needsReviewAmount += amt
    }
  }

  health.resolvedPct = health.totalTxns > 0
    ? Math.round(((health.totalTxns - health.needsReviewCount) / health.totalTxns) * 100)
    : 100

  return health
}
