export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'
import { formatDate, daysDiff } from '@/lib/format'
import { labelFor, colorFor } from '@/lib/categories'
import { getReconciliationHealth } from '@/lib/reconciliation-health'
import { AnomalyPanel } from '@/components/AnomalyPanel'

type AgingBucket = 'current' | '1-30' | '31-60' | '61-90' | '90+'
const BUCKET_ORDER: AgingBucket[] = ['current', '1-30', '31-60', '61-90', '90+']
const BUCKET_LABEL: Record<AgingBucket, string> = {
  current: 'Not yet due',
  '1-30': '1–30 days',
  '31-60': '31–60 days',
  '61-90': '61–90 days',
  '90+': '90+ days',
}

function bucketFor(dueDate: Date | null, today: Date): AgingBucket {
  if (!dueDate) return 'current'
  const age = daysDiff(dueDate, today)
  if (age <= 0) return 'current'
  if (age <= 30) return '1-30'
  if (age <= 60) return '31-60'
  if (age <= 90) return '61-90'
  return '90+'
}

async function getFinanceData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const [openInvoices, account, health, taxByMonth, bigTxns, burnMonths, vendorSpend, dpoPayments, statements, gstinRisk] = await Promise.all([
    prisma.invoice.findMany({
      where: { orgId: org.id, status: { in: ['unpaid', 'partially_paid', 'overdue'] } },
      include: { vendor: true },
    }),
    prisma.companyBankAccount.findFirst({
      where: { orgId: org.id },
      orderBy: { balanceAsOf: 'desc' },
    }),
    getReconciliationHealth(org.id),
    prisma.$queryRaw<{ month: string; tax: bigint; subtotal: bigint; total: bigint; count: number }[]>`
      SELECT to_char(issue_date, 'YYYY-MM') AS month,
             SUM(tax)::bigint AS tax,
             SUM(subtotal)::bigint AS subtotal,
             SUM(total)::bigint AS total,
             COUNT(*)::int AS count
      FROM invoice
      WHERE org_id = ${org.id}
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 6`,
    prisma.$queryRaw<{
      id: string
      txn_date: Date
      description: string
      amount: bigint
      direction: string
      payee_name: string | null
      category: string | null
    }[]>`
      SELECT t.id, t.txn_date, t.description, t.amount, t.direction,
             p.name AS payee_name,
             COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category, 'uncategorized') AS category
      FROM bank_transaction t
      LEFT JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id}
      ORDER BY t.amount DESC
      LIMIT 10`,
    // Burn rate: business spend (excludes internal transfers & owner drawings, same
    // definition as /cashflow's "business spending"), completed calendar months only.
    prisma.$queryRaw<{ month: string; total: bigint }[]>`
      SELECT to_char(t.txn_date, 'YYYY-MM') AS month, SUM(t.amount)::bigint AS total
      FROM bank_transaction t
      LEFT JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id} AND t.direction = 'debit'
        AND to_char(t.txn_date, 'YYYY-MM') < to_char(CURRENT_DATE, 'YYYY-MM')
        AND COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category)
            NOT IN ('internal_transfer', 'owner_withdrawal')
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 3`,
    // Lifetime spend per vendor, from recorded payments — the ground truth for
    // "who did we actually pay", independent of invoice status. Recorded
    // payments plus not-yet-matched categorized bank spend from linked payees
    // (same two-part definition as the vendor detail page's "Paid month on
    // month" chart) — using Payment alone undercounts vendors whose spend is
    // categorized but not yet invoice-matched, which is most of them early on.
    prisma.$queryRaw<{ vendor_id: string; name: string; total: bigint }[]>`
      SELECT v.id AS vendor_id, v.name,
             (COALESCE(pay.total, 0) + COALESCE(unconf.total, 0))::bigint AS total
      FROM vendor v
      LEFT JOIN (
        SELECT vendor_id, SUM(amount)::bigint AS total
        FROM payment WHERE org_id = ${org.id} GROUP BY vendor_id
      ) pay ON pay.vendor_id = v.id
      LEFT JOIN (
        SELECT p.vendor_id, SUM(t.amount)::bigint AS total
        FROM bank_transaction t JOIN payee p ON p.id = t.payee_id
        WHERE t.org_id = ${org.id} AND t.direction = 'debit' AND p.vendor_id IS NOT NULL
          AND t.match_state NOT IN ('confirmed', 'ignored')
        GROUP BY p.vendor_id
      ) unconf ON unconf.vendor_id = v.id
      WHERE v.org_id = ${org.id} AND (pay.total IS NOT NULL OR unconf.total IS NOT NULL)`,
    // DPO input: payments against an invoice in the last 6 months, with the
    // invoice's issue date so we can measure issue → payment lag.
    prisma.payment.findMany({
      where: {
        orgId: org.id,
        invoiceId: { not: null },
        paidOn: { gte: new Date(today.getFullYear(), today.getMonth() - 6, today.getDate()) },
      },
      include: { invoice: { select: { issueDate: true } } },
    }),
    prisma.bankStatement.findMany({
      where: { orgId: org.id },
      orderBy: { periodStart: 'asc' },
      select: { periodStart: true, periodEnd: true, periodLabel: true },
    }),
    // ITC risk: GST input tax credit requires a valid vendor GSTIN on the
    // invoice — tax paid to a vendor with no GSTIN on file can't be claimed.
    prisma.invoice.findMany({
      where: { orgId: org.id, tax: { gt: 0 }, vendor: { gstin: null } },
      select: { id: true, number: true, tax: true, vendor: { select: { id: true, name: true } } },
      orderBy: { tax: 'desc' },
    }),
  ])

  // Aging: bucket every open invoice by days past due, both overall and per vendor.
  const bucketTotals = new Map<AgingBucket, { amount: number; count: number }>()
  for (const b of BUCKET_ORDER) bucketTotals.set(b, { amount: 0, count: 0 })

  const vendorTotals = new Map<string, { name: string; amount: number; count: number; oldestBucket: AgingBucket }>()

  let totalOutstanding = 0
  for (const inv of openInvoices) {
    const outstanding = Number(inv.total - inv.amountPaid)
    if (outstanding <= 0) continue
    totalOutstanding += outstanding

    const bucket = bucketFor(inv.dueDate, today)
    const bt = bucketTotals.get(bucket)!
    bt.amount += outstanding
    bt.count += 1

    let vt = vendorTotals.get(inv.vendorId)
    if (!vt) {
      vt = { name: inv.vendor.name, amount: 0, count: 0, oldestBucket: 'current' }
      vendorTotals.set(inv.vendorId, vt)
    }
    vt.amount += outstanding
    vt.count += 1
    if (BUCKET_ORDER.indexOf(bucket) > BUCKET_ORDER.indexOf(vt.oldestBucket)) vt.oldestBucket = bucket
  }

  const overdueAmount = BUCKET_ORDER.filter((b) => b !== 'current').reduce((s, b) => s + bucketTotals.get(b)!.amount, 0)

  const topVendors = Array.from(vendorTotals.entries())
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10)

  // Reconciliation health comes from the shared helper (lib/reconciliation-health.ts)
  // so this page and /dashboard can never quietly disagree on what "resolved" means.
  const matchBuckets = {
    confirmed_match: { label: 'Matched to invoice/payment', color: '#1f8a5f', count: health.confirmedMatchCount, amount: health.confirmedMatchAmount },
    resolved_other: { label: 'Categorised (no invoice needed)', color: '#2f5fd6', count: health.resolvedOtherCount, amount: health.resolvedOtherAmount },
    ignored: { label: 'Ignored', color: '#6b7280', count: health.ignoredCount, amount: health.ignoredAmount },
    needs_review: { label: 'Needs review', color: '#c23b3b', count: health.needsReviewCount, amount: health.needsReviewAmount },
  }
  const totalTxns = health.totalTxns
  const unreconciledCount = health.needsReviewCount
  const unreconciledAmount = health.needsReviewAmount
  const reconciledPct = health.resolvedPct

  const cashInBank = account?.balance != null ? Number(account.balance) : null
  const cashAsOf = account?.balanceAsOf ? account.balanceAsOf.toISOString().split('T')[0] : null

  // Cash runway: avg burn over the last N completed months vs cash on hand.
  const avgBurn = burnMonths.length > 0 ? burnMonths.reduce((s, m) => s + Number(m.total), 0) / burnMonths.length : 0
  const runwayMonths = cashInBank != null && avgBurn > 0 ? cashInBank / avgBurn : null

  // Forward cash forecast: cash left if every open payable due within each
  // window gets paid on time. Deliberately simple — it does NOT also net out
  // ongoing day-to-day burn (that's the separate Runway card), so a vendor
  // payment is never subtracted twice. Invoices with no due date are treated
  // as payable at any time, same as the "Not yet due" aging bucket does.
  const dueWithin = (days: number) =>
    openInvoices.reduce((s, inv) => {
      const outstanding = Number(inv.total - inv.amountPaid)
      if (outstanding <= 0) return s
      if (!inv.dueDate) return s + outstanding
      return daysDiff(today, inv.dueDate) <= days ? s + outstanding : s
    }, 0)
  const cashForecast = [30, 60, 90].map((days) => {
    const due = dueWithin(days)
    return { days, due, cashAfter: cashInBank != null ? cashInBank - due : null }
  })

  // Vendor spend concentration — lifetime spend (payments + uninvoiced but
  // categorized bank debits), top 5 as % of total.
  const totalVendorSpend = vendorSpend.reduce((s, v) => s + Number(v.total), 0)
  const topSpendVendors = vendorSpend
    .map((v) => ({
      id: v.vendor_id,
      name: v.name,
      amount: Number(v.total),
      pct: totalVendorSpend > 0 ? (Number(v.total) / totalVendorSpend) * 100 : 0,
    }))
    .filter((v) => v.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)
  const concentrationRisk = topSpendVendors.length > 0 && topSpendVendors[0].pct >= 25

  // DPO: amount-weighted average days between invoice issue and payment, last 6 months.
  let dpoWeightedDays = 0
  let dpoWeight = 0
  for (const p of dpoPayments) {
    if (!p.invoice) continue
    const lag = daysDiff(p.invoice.issueDate, p.paidOn)
    if (lag < 0) continue
    const amt = Number(p.amount)
    dpoWeightedDays += lag * amt
    dpoWeight += amt
  }
  const dpo = dpoWeight > 0 ? Math.round(dpoWeightedDays / dpoWeight) : null

  // Statement coverage: flag gaps of more than 3 days between one statement's
  // period end and the next one's start, so books aren't silently missing weeks.
  const coverageGaps: { from: string; to: string; days: number }[] = []
  const datedStatements = statements.filter((s) => s.periodStart && s.periodEnd) as { periodStart: Date; periodEnd: Date; periodLabel: string }[]
  datedStatements.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime())
  for (let i = 1; i < datedStatements.length; i++) {
    const gapDays = daysDiff(datedStatements[i - 1].periodEnd, datedStatements[i].periodStart)
    if (gapDays > 3) {
      coverageGaps.push({
        from: datedStatements[i - 1].periodEnd.toISOString().split('T')[0],
        to: datedStatements[i].periodStart.toISOString().split('T')[0],
        days: gapDays,
      })
    }
  }
  const coverageStart = datedStatements[0]?.periodStart.toISOString().split('T')[0] ?? null
  const coverageEnd = datedStatements[datedStatements.length - 1]?.periodEnd.toISOString().split('T')[0] ?? null

  return {
    cashInBank,
    cashAsOf,
    totalOutstanding,
    overdueAmount,
    openInvoiceCount: openInvoices.filter((i) => Number(i.total - i.amountPaid) > 0).length,
    bucketTotals,
    topVendors,
    matchBuckets,
    totalTxns,
    reconciledPct,
    unreconciledCount,
    unreconciledAmount,
    taxByMonth: taxByMonth.map((r) => ({ ...r, tax: Number(r.tax), subtotal: Number(r.subtotal), total: Number(r.total) })),
    bigTxns: bigTxns.map((t) => ({ ...t, amount: Number(t.amount) })),
    avgBurn,
    runwayMonths,
    cashForecast,
    burnMonthCount: burnMonths.length,
    topSpendVendors,
    concentrationRisk,
    dpo,
    dpoSampleSize: dpoPayments.filter((p) => p.invoice).length,
    coverageGaps,
    coverageStart,
    coverageEnd,
    gstinRisk: gstinRisk.map((i) => ({ id: i.id, number: i.number, tax: Number(i.tax), vendorId: i.vendor.id, vendorName: i.vendor.name })),
    gstinRiskTotal: gstinRisk.reduce((s, i) => s + Number(i.tax), 0),
  }
}

function monthLabel(m: string): string {
  return new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
}

const th: React.CSSProperties = {
  padding: '8px 12px',
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--text-muted)',
  borderBottom: '1px solid var(--border3)',
  textAlign: 'right',
  whiteSpace: 'nowrap',
}
const tdNum: React.CSSProperties = {
  padding: '9px 12px',
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 12,
  color: 'var(--text)',
  textAlign: 'right',
  whiteSpace: 'nowrap',
}

function Card({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden', marginBottom: 20 }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{title}</span>
        {sub && <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{sub}</span>}
      </div>
      {children}
    </div>
  )
}

export default async function FinancePage() {
  const data = await getFinanceData()
  if (!data) redirect('/onboarding')

  const {
    cashInBank, cashAsOf, totalOutstanding, overdueAmount, openInvoiceCount,
    bucketTotals, topVendors, matchBuckets, totalTxns, reconciledPct,
    unreconciledCount, unreconciledAmount, taxByMonth, bigTxns,
    avgBurn, runwayMonths, cashForecast, burnMonthCount, topSpendVendors, concentrationRisk,
    dpo, dpoSampleSize, coverageGaps, coverageStart, coverageEnd,
    gstinRisk, gstinRiskTotal,
  } = data

  const maxBucket = Math.max(...BUCKET_ORDER.map((b) => bucketTotals.get(b)!.amount), 1)

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Finance Overview</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
            Payables aging, runway, tax exposure, reconciliation health and the largest transactions — everything a founder or accountant checks first.
          </p>
        </div>
        <a
          href="/api/finance/export"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'var(--surface)', color: 'var(--text)',
            border: '1px solid var(--border)', borderRadius: 7, padding: '7px 14px',
            fontWeight: 600, fontSize: 12.5, textDecoration: 'none', whiteSpace: 'nowrap',
          }}
        >
          <svg width="12" height="12" fill="none" viewBox="0 0 12 12">
            <path d="M6 1v8M2.5 6L6 9.5 9.5 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M1 10h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Download ledger (CSV)
        </a>
      </div>

      {/* Headline KPIs */}
      <div className="rg-summary" style={{ marginBottom: 20 }}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>{cashInBank != null ? 'Cash in bank now' : 'Cash in bank'}</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--brand)' }}>{cashInBank != null ? inr(cashInBank) : '—'}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{cashAsOf ? `balance as of ${cashAsOf}` : 'no balance recorded'}</div>
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Total payables outstanding</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)' }}>{inr(totalOutstanding)}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{openInvoiceCount} open invoices</div>
        </div>
        <div style={{ background: 'var(--danger-bg)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--danger-border)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--danger-text)', fontWeight: 600, marginBottom: 5 }}>Past due</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--danger-text)' }}>{inr(overdueAmount)}</div>
          <div style={{ fontSize: 10.5, color: 'var(--danger-text)', marginTop: 4 }}>across all aging buckets past due</div>
        </div>
        <div style={{ background: unreconciledCount > 0 ? 'var(--warning-bg)' : 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: `1px solid ${unreconciledCount > 0 ? 'var(--warning-border)' : 'var(--border)'}` }}>
          <div style={{ fontSize: 11.5, color: unreconciledCount > 0 ? 'var(--warning-text)' : 'var(--text-muted)', fontWeight: 600, marginBottom: 5 }}>Unreconciled transactions</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: unreconciledCount > 0 ? 'var(--warning-text)' : 'var(--text)' }}>{unreconciledCount}</div>
          <div style={{ fontSize: 10.5, color: unreconciledCount > 0 ? 'var(--warning-text)' : 'var(--text-muted)', marginTop: 4 }}>{inr(unreconciledAmount)} not yet matched or confirmed</div>
        </div>
      </div>

      {/* Entrepreneur / accountant secondary KPIs: runway, burn, DPO */}
      <div className="rg-summary" style={{ marginBottom: 20 }}>
        <div className="span-2" style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: `1px solid ${runwayMonths != null && runwayMonths < 3 ? 'var(--danger-border)' : 'var(--border)'}` }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Cash runway</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: runwayMonths != null && runwayMonths < 3 ? 'var(--danger-text)' : 'var(--text)' }}>
            {runwayMonths != null ? `${runwayMonths >= 10 ? Math.round(runwayMonths) : runwayMonths.toFixed(1)} months` : '—'}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
            {burnMonthCount > 0 ? `at the avg ${inr(avgBurn)}/mo burn over the last ${burnMonthCount} month${burnMonthCount !== 1 ? 's' : ''}` : 'not enough completed months of spend yet'}
          </div>
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Avg monthly burn</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)' }}>{inr(avgBurn)}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>excl. internal transfers &amp; owner drawings</div>
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Days payable outstanding</div>
          <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)' }}>{dpo != null ? `${dpo} days` : '—'}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{dpoSampleSize > 0 ? `avg issue-to-payment lag, ${dpoSampleSize} payments/6mo` : 'no invoice payments in the last 6 months'}</div>
        </div>
      </div>

      <AnomalyPanel />

      {/* Forward cash forecast */}
      <Card title="Cash position if you pay everything on time" sub="cash in bank minus payables due within each window">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                <th style={{ ...th, textAlign: 'left' }}>Window</th>
                <th style={th}>Payables due</th>
                <th style={th}>Cash after paying them</th>
              </tr>
            </thead>
            <tbody>
              {cashForecast.map((f) => (
                <tr key={f.days} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)' }}>Next {f.days} days</td>
                  <td style={tdNum}>{inr(f.due)}</td>
                  <td style={{ ...tdNum, fontWeight: 600, color: f.cashAfter != null && f.cashAfter < 0 ? 'var(--danger-text)' : 'var(--text)' }}>
                    {f.cashAfter != null ? inr(f.cashAfter) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
          Assumes every open invoice due in that window gets paid in full and on time — a conservative "worst case for cash" view, separate from the ongoing burn-rate runway above.
        </div>
      </Card>

      {/* AP Aging */}
      <Card title="Payables aging" sub="open invoices bucketed by days past due">
        <div className="chart-scroll">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 18, padding: '20px 24px 10px', height: 140 }}>
            {BUCKET_ORDER.map((b) => {
              const cell = bucketTotals.get(b)!
              return (
                <div key={b} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 3, width: '100%' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 600, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text-mid)', whiteSpace: 'nowrap' }}>
                      {cell.amount > 0 ? inr(cell.amount) : '–'}
                    </span>
                    <div
                      style={{
                        width: '60%',
                        maxWidth: 64,
                        borderRadius: '4px 4px 0 0',
                        background: b === 'current' ? '#1f8a5f' : b === '90+' ? '#c23b3b' : '#b5760f',
                        opacity: 0.85,
                        minHeight: 3,
                        height: `calc((100% - 18px) * ${cell.amount / maxBucket})`,
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500, textAlign: 'center' }}>{BUCKET_LABEL[b]}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{cell.count} inv.</div>
                </div>
              )
            })}
          </div>
        </div>
      </Card>

      <div className="rg-2" style={{ alignItems: 'start' }}>
        {/* Top vendors by outstanding payable */}
        <Card title="Vendors with most owed" sub="top 10 by outstanding balance">
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>Vendor</th>
                  <th style={th}>Invoices</th>
                  <th style={th}>Oldest bucket</th>
                  <th style={th}>Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {topVendors.length === 0 && (
                  <tr><td colSpan={4} style={{ padding: '18px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>No open payables.</td></tr>
                )}
                {topVendors.map((v) => (
                  <tr key={v.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5 }}>
                      <Link href={`/vendors/${v.id}`} style={{ color: 'var(--text)', textDecoration: 'none', fontWeight: 500 }}>{v.name}</Link>
                    </td>
                    <td style={{ ...tdNum }}>{v.count}</td>
                    <td style={{ ...tdNum, color: v.oldestBucket === 'current' ? 'var(--text-mid)' : v.oldestBucket === '90+' ? '#c23b3b' : '#b5760f' }}>
                      {BUCKET_LABEL[v.oldestBucket]}
                    </td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{inr(v.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Reconciliation health */}
        <Card title="Reconciliation health" sub={`${reconciledPct}% resolved`}>
          <div style={{ padding: '14px 20px 6px' }}>
            <div style={{ height: 8, borderRadius: 99, background: 'var(--surface2)', overflow: 'hidden', display: 'flex' }}>
              <div style={{ width: `${reconciledPct}%`, background: '#1f8a5f' }} />
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>State</th>
                  <th style={th}>Count</th>
                  <th style={th}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(matchBuckets).filter((m) => m.count > 0).map((m) => (
                  <tr key={m.label} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)' }}>
                      <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: m.color, marginRight: 8 }} />
                      {m.label}
                    </td>
                    <td style={tdNum}>{m.count}</td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{inr(m.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
            {totalTxns} debit transactions total · <Link href="/reconciliation" style={{ color: 'var(--brand)' }}>clear the ones needing review in Bank Reconciliation</Link>.
          </div>
        </Card>
      </div>

      <div className="rg-2" style={{ alignItems: 'start' }}>
        {/* Vendor spend concentration */}
        <Card
          title="Vendor spend concentration"
          sub="top 5 by lifetime payments"
        >
          {concentrationRisk && (
            <div style={{ margin: '12px 20px 0', padding: '8px 12px', borderRadius: 8, background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', fontSize: 11.5, color: 'var(--warning-text)' }}>
              {topSpendVendors[0].name} alone accounts for {topSpendVendors[0].pct.toFixed(0)}% of all spend — a single-vendor dependency worth watching.
            </div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>Vendor</th>
                  <th style={th}>Share of spend</th>
                  <th style={th}>Lifetime paid</th>
                </tr>
              </thead>
              <tbody>
                {topSpendVendors.length === 0 && (
                  <tr><td colSpan={3} style={{ padding: '18px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>No recorded payments yet.</td></tr>
                )}
                {topSpendVendors.map((v) => (
                  <tr key={v.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5 }}>
                      <Link href={`/vendors/${v.id}`} style={{ color: 'var(--text)', textDecoration: 'none', fontWeight: 500 }}>{v.name}</Link>
                    </td>
                    <td style={{ ...tdNum, color: v.pct >= 25 ? '#b5760f' : 'var(--text-mid)' }}>{v.pct.toFixed(1)}%</td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{inr(v.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Bank statement coverage */}
        <Card title="Bank statement coverage" sub={coverageStart && coverageEnd ? `${coverageStart} → ${coverageEnd}` : undefined}>
          <div style={{ padding: '14px 20px' }}>
            {coverageGaps.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#1f8a5f' }}>No gaps detected — statements cover a continuous period, so figures above reflect the full history.</div>
            ) : (
              <>
                <div style={{ fontSize: 12.5, color: 'var(--warning-text)', marginBottom: 10 }}>
                  {coverageGaps.length} gap{coverageGaps.length !== 1 ? 's' : ''} found in uploaded statements — numbers above may understate reality for these periods.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {coverageGaps.map((g, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 10px', borderRadius: 8, background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', fontSize: 12 }}>
                      <span style={{ color: 'var(--text)' }}>{g.from} → {g.to}</span>
                      <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--warning-text)', fontWeight: 600 }}>{g.days} days missing</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          <div style={{ padding: '0 20px 14px', fontSize: 11.5, color: 'var(--text-muted)' }}>
            Upload any missing months in <Link href="/reconciliation" style={{ color: 'var(--brand)' }}>Bank Reconciliation</Link> to close the gap.
          </div>
        </Card>
      </div>

      {/* Tax / GST summary */}
      <Card title="Tax on purchase invoices" sub="last 6 months · from vendor invoices">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                <th style={{ ...th, textAlign: 'left' }}>Month</th>
                <th style={th}>Invoices</th>
                <th style={th}>Subtotal</th>
                <th style={th}>Tax</th>
                <th style={th}>Total invoiced</th>
              </tr>
            </thead>
            <tbody>
              {taxByMonth.length === 0 && (
                <tr><td colSpan={5} style={{ padding: '18px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>No invoices yet.</td></tr>
              )}
              {taxByMonth.map((r) => (
                <tr key={r.month} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)' }}>{monthLabel(r.month)}</td>
                  <td style={tdNum}>{r.count}</td>
                  <td style={tdNum}>{inr(r.subtotal)}</td>
                  <td style={{ ...tdNum, color: '#b5760f' }}>{inr(r.tax)}</td>
                  <td style={{ ...tdNum, fontWeight: 600 }}>{inr(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* GST Input Tax Credit risk */}
      {gstinRisk.length > 0 && (
        <Card title="Input Tax Credit at risk" sub="invoices with GST but no vendor GSTIN on file">
          <div style={{ padding: '12px 20px 0' }}>
            <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', fontSize: 12, color: 'var(--warning-text)' }}>
              {inr(gstinRiskTotal)} of GST paid can't be claimed as Input Tax Credit until these vendors' GSTIN is on file.
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>Vendor</th>
                  <th style={{ ...th, textAlign: 'left' }}>Invoice</th>
                  <th style={th}>Tax at risk</th>
                </tr>
              </thead>
              <tbody>
                {gstinRisk.map((i) => (
                  <tr key={i.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5 }}>
                      <Link href={`/vendors/${i.vendorId}`} style={{ color: 'var(--text)', textDecoration: 'none', fontWeight: 500 }}>{i.vendorName}</Link>
                    </td>
                    <td style={{ padding: '9px 12px', fontSize: 12.5 }}>
                      <Link href={`/invoices/${i.id}`} style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--brand)', textDecoration: 'none' }}>{i.number || '—'}</Link>
                    </td>
                    <td style={{ ...tdNum, fontWeight: 600, color: '#b5760f' }}>{inr(i.tax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
            Add the vendor's GSTIN on their <Link href="/vendors" style={{ color: 'var(--brand)' }}>vendor page</Link> once you have it.
          </div>
        </Card>
      )}

      {/* Largest transactions */}
      <Card title="Largest transactions" sub="top 10 by amount, across all bank statements">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                <th style={{ ...th, textAlign: 'left' }}>Date</th>
                <th style={{ ...th, textAlign: 'left' }}>Description</th>
                <th style={{ ...th, textAlign: 'left' }}>Category</th>
                <th style={th}>Direction</th>
                <th style={th}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {bigTxns.map((t) => {
                const meta = colorFor(t.category ?? 'other')
                return (
                  <tr key={t.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text-mid)', whiteSpace: 'nowrap' }}>{formatDate(t.txn_date)}</td>
                    <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)' }}>
                      {t.payee_name ?? t.description}
                    </td>
                    <td style={{ padding: '9px 12px', fontSize: 12, color: 'var(--text-mid)' }}>
                      <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: meta.color, marginRight: 6 }} />
                      {labelFor(t.category ?? 'other')}
                    </td>
                    <td style={{ ...tdNum, color: t.direction === 'credit' ? '#1f8a5f' : 'var(--text)' }}>{t.direction === 'credit' ? 'In' : 'Out'}</td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{inr(t.amount)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
