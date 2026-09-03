export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { effectiveCategory, isResolved } from '@/lib/payees'
import { ReconClient } from '@/components/ReconClient'
import { StatementUploadForm } from '@/components/StatementUploadForm'
import { RecurringSuggestions } from '@/components/RecurringSuggestions'
import type { MatchCard, NeedsGroup, AutoRow, ReconStats, OpenInvoiceOption, VendorOption } from '@/components/ReconClient'

async function getReconData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const statement = await prisma.bankStatement.findFirst({
    where: { orgId: org.id },
    orderBy: { createdAt: 'desc' },
  })
  if (!statement) return { empty: true as const }

  // Review covers ALL statements — with incremental uploads, older pending
  // lines must stay in the inbox after a newer statement arrives.
  const debits = await prisma.bankTransaction.findMany({
    where: { orgId: org.id, direction: 'debit' },
    include: {
      payee: true,
      suggestions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          invoice: { include: { vendor: true } },
          payment: { include: { invoice: true, vendor: true } },
        },
      },
    },
    orderBy: { txnDate: 'desc' },
  })

  // Credits are informational — aggregate only.
  const creditAgg = await prisma.bankTransaction.aggregate({
    where: { orgId: org.id, direction: 'credit' },
    _count: { _all: true },
    _sum: { amount: true },
  })

  const matches: MatchCard[] = []
  const needsMap = new Map<string, NeedsGroup>()
  const autoMap = new Map<string, AutoRow>()
  let confirmedCount = 0
  let confirmedAmount = 0
  let ignoredCount = 0
  let resolvedDebits = 0

  for (const txn of debits) {
    const sugg = txn.suggestions[0] ?? null
    const cat = effectiveCategory(txn)
    const resolved = isResolved(txn)
    if (resolved) resolvedDebits++

    if (txn.matchState === 'confirmed') {
      confirmedCount++
      confirmedAmount += Number(txn.amount)
      continue
    }
    if (txn.matchState === 'ignored') {
      ignoredCount++
      continue
    }

    // Lane C: resolved by a confirmed category (payee rule or per-txn).
    if (resolved) {
      const key = txn.payeeId ?? '__txn_' + txn.id
      const row = autoMap.get(key)
      if (row) {
        row.count++
        row.total += Number(txn.amount)
      } else {
        autoMap.set(key, {
          key,
          name: txn.payee?.name ?? txn.partyName ?? txn.description.slice(0, 48),
          category: cat.category ?? 'other',
          count: 1,
          total: Number(txn.amount),
        })
      }
      continue
    }

    // Lane A: actionable suggestion (high/medium invoice match, or recorded payment).
    const actionable =
      txn.matchState === 'suggested' &&
      sugg &&
      sugg.isAccepted === null &&
      (sugg.paymentId !== null || (sugg.invoiceId !== null && sugg.confidence !== 'low'))
    if (actionable) {
      matches.push({
        id: txn.id,
        date: txn.txnDate.toISOString().split('T')[0],
        name: txn.payee?.name ?? txn.partyName ?? txn.description.slice(0, 48),
        ref: txn.partyUpiId ?? txn.description.slice(0, 70),
        amount: Number(txn.amount),
        suggestion: {
          type: sugg.paymentId ? 'payment' : 'invoice',
          invoiceNumber: sugg.payment?.invoice?.number ?? sugg.invoice?.number ?? null,
          vendorName: sugg.payment?.vendor?.name ?? sugg.invoice?.vendor.name ?? null,
          invoiceTotal: sugg.invoice ? Number(sugg.invoice.total) : null,
          confidence: sugg.confidence,
          reason: sugg.reason,
        },
      })
      continue
    }

    // Lane B: needs a category or an invoice, grouped by payee.
    const key = txn.payeeId ?? '__txn_' + txn.id
    const lowHint =
      sugg && sugg.invoiceId && sugg.confidence === 'low' && sugg.invoice
        ? `${sugg.invoice.number} · ${sugg.invoice.vendor.name}?`
        : null
    const entry = {
      id: txn.id,
      date: txn.txnDate.toISOString().split('T')[0],
      ref: txn.partyUpiId ?? txn.description.slice(0, 70),
      description: txn.description,
      amount: Number(txn.amount),
      lowHint,
    }
    const grp = needsMap.get(key)
    if (grp) {
      grp.count++
      grp.total += entry.amount
      if (entry.date > grp.lastDate) grp.lastDate = entry.date
      grp.txns.push(entry)
    } else {
      needsMap.set(key, {
        key,
        payeeId: txn.payeeId,
        vendorId: txn.payee?.vendorId ?? null,
        // A confirmed vendor_payment rule means the human already decided —
        // the group only lingers because its payments await invoice matches.
        ruleConfirmed: !!txn.payee?.categoryConfirmed,
        name: txn.payee?.name ?? txn.partyName ?? txn.description.slice(0, 48),
        sub: txn.partyUpiId ?? (txn.partyName ? null : txn.description.slice(0, 70)),
        suggestedCategory: cat.category ?? 'other',
        count: 1,
        total: entry.amount,
        lastDate: entry.date,
        txns: [entry],
      })
    }
  }

  const needsGroups = Array.from(needsMap.values()).sort((a, b) => b.total - a.total)
  const autoRows = Array.from(autoMap.values()).sort((a, b) => b.total - a.total)

  const stats: ReconStats = {
    totalDebits: debits.length,
    resolvedDebits,
    matchCount: matches.length,
    needsCount: needsGroups.reduce((s, g) => s + g.count, 0),
    confirmedCount,
    confirmedAmount,
    ignoredCount,
    creditCount: creditAgg._count._all,
    creditAmount: Number(creditAgg._sum.amount ?? 0),
  }

  const openInvoices = await prisma.invoice.findMany({
    where: { orgId: org.id, status: { in: ['unpaid', 'partially_paid', 'overdue'] } },
    include: { vendor: { select: { name: true } } },
    orderBy: { issueDate: 'desc' },
  })
  const openInvoiceOptions: OpenInvoiceOption[] = openInvoices.map((inv) => ({
    id: inv.id,
    label: `${inv.number} · ${inv.vendor.name} · ₹${(Number(inv.total - inv.amountPaid) / 100).toLocaleString('en-IN')} due`,
  }))

  const vendors = await prisma.vendor.findMany({
    where: { orgId: org.id, active: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
  const vendorOptions: VendorOption[] = vendors

  return {
    empty: false as const,
    periodLabel: statement.periodLabel,
    stats,
    matches,
    needsGroups,
    autoRows,
    openInvoiceOptions,
    vendorOptions,
  }
}

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<{ imported?: string; skipped?: string }>
}) {
  const data = await getReconData()
  if (!data) redirect('/onboarding')

  const { imported, skipped } = await searchParams
  const importedN = imported ? Number(imported) : null
  const skippedN = skipped ? Number(skipped) : 0

  return (
    <div style={{ padding: '24px' }}>
      {importedN !== null && (
        <div style={{
          marginBottom: 16, padding: '9px 14px', borderRadius: 8, fontSize: 12.5,
          background: 'var(--success-bg)', border: '1px solid var(--success-border)', color: 'var(--success-text)',
        }}>
          Statement imported: {importedN.toLocaleString('en-IN')} new transaction{importedN !== 1 ? 's' : ''}
          {skippedN > 0 && <> · {skippedN.toLocaleString('en-IN')} duplicate{skippedN !== 1 ? 's' : ''} skipped (already imported earlier)</>}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20, gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Bank Reconciliation</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
            {!data.empty && data.periodLabel ? `Latest statement: ${data.periodLabel} · ` : ''}
            Match payments to invoices, categorise the rest
          </p>
        </div>
        <StatementUploadForm compact />
      </div>

      {data.empty ? (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '48px 32px', textAlign: 'center' }}>
          <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>No bank transactions yet.</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 8 }}>
            Upload a bank statement above to get started.
          </div>
        </div>
      ) : (
        <>
        <RecurringSuggestions />
        <ReconClient
          stats={data.stats}
          matches={data.matches}
          needsGroups={data.needsGroups}
          autoRows={data.autoRows}
          openInvoices={data.openInvoiceOptions}
          vendors={data.vendorOptions}
        />
        </>
      )}
    </div>
  )
}
