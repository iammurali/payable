export const dynamic = 'force-dynamic'

import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { ReconClient } from '@/components/ReconClient'

async function getReconData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const statement = await prisma.bankStatement.findFirst({
    where: { orgId: org.id },
    orderBy: { createdAt: 'desc' },
  })
  if (!statement) return { stats: { matched: 0, total: 0, needsReview: 0, pct: 0 }, transactions: [] }

  const txns = await prisma.bankTransaction.findMany({
    where: { statementId: statement.id },
    include: {
      suggestions: {
        include: { invoice: { include: { vendor: true } } },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
    orderBy: { txnDate: 'desc' },
  })

  const total = txns.length
  const matched = txns.filter((t) => t.matchState === 'confirmed').length
  const ignored = txns.filter((t) => t.matchState === 'ignored').length
  const needsReview = total - matched - ignored
  const pct = total > 0 ? Math.round((matched / total) * 100) : 0

  const transactions = txns.map((txn) => {
    const sugg = txn.suggestions[0] ?? null
    return {
      id: txn.id,
      date: txn.txnDate.toISOString().split('T')[0],
      description: txn.description,
      amount: Number(txn.amount),
      direction: txn.direction,
      matchState: txn.matchState,
      suggestion: sugg
        ? {
            invoiceNumber: sugg.invoice?.number ?? null,
            vendorName: sugg.invoice?.vendor.name ?? null,
            invoiceId: sugg.invoiceId,
            amount: sugg.invoice ? Number(sugg.invoice.total) : null,
            confidence: sugg.confidence,
            reason: sugg.reason,
            isAccepted: sugg.isAccepted,
          }
        : null,
    }
  })

  return { stats: { matched, total, needsReview, pct }, transactions }
}

export default async function ReconciliationPage() {
  const data = await getReconData()
  if (!data) return <div style={{ padding: 32 }}>No org found.</div>

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Bank Reconciliation</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
          Review and confirm bank transaction matches
        </p>
      </div>

      {data.transactions.length === 0 ? (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '48px 32px', textAlign: 'center' }}>
          <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>No bank transactions to reconcile.</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 8 }}>
            <a href="/company" style={{ color: 'var(--brand)' }}>Upload a bank statement</a> to get started.
          </div>
        </div>
      ) : (
        <ReconClient stats={data.stats} transactions={data.transactions} />
      )}
    </div>
  )
}
