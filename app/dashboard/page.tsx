export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { Chip } from '@/components/ui/Chip'
import { getReconciliationHealth } from '@/lib/reconciliation-health'
import { DeleteCardButton } from '@/components/DeleteCardButton'

async function getDashboardData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const today = new Date()
  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const endOfWeek = new Date(today)
  endOfWeek.setDate(today.getDate() + 7)

  const [invoices, activeVendors, unmatchedTxns, recentActivity, account, health, latestTxn, cardRows] = await Promise.all([
    prisma.invoice.findMany({
      where: { orgId: org.id },
      include: { vendor: true },
    }),
    prisma.vendor.count({ where: { orgId: org.id, active: true } }),
    // Debits still needing review: no confirmed match and no confirmed
    // non-AP category (credits auto-resolve, so they don't count).
    prisma.bankTransaction.count({
      where: {
        orgId: org.id,
        direction: 'debit',
        matchState: { in: ['unmatched', 'searching', 'suggested'] },
        AND: [
          { OR: [{ category: null }, { category: 'vendor_payment' }] },
          {
            OR: [
              { payeeId: null },
              { payee: { categoryConfirmed: false } },
              { payee: { category: 'vendor_payment' } },
            ],
          },
        ],
      },
    }),
    prisma.auditEvent.findMany({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    prisma.companyBankAccount.findFirst({
      where: { orgId: org.id },
      orderBy: { balanceAsOf: 'desc' },
    }),
    // Shared with /finance so the two screens can never quietly disagree on
    // what "reconciled" means (a real bug found in an earlier QA pass).
    getReconciliationHealth(org.id),
    prisma.bankTransaction.aggregate({ where: { orgId: org.id }, _max: { txnDate: true } }),
    prisma.dashboardCard.findMany({
      where: { orgId: org.id },
      include: { items: { include: { txn: { select: { amount: true, direction: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
  ])

  // P&L headline uses the most recent month that actually has transactions —
  // not blindly the calendar's current month, which would silently show ₹0
  // (and look broken) the moment a statement upload lags behind. Same
  // cash-basis convention as /cashflow's "business spending".
  const latestTxnDate = latestTxn._max.txnDate ?? today
  const pnlMonthStart = new Date(latestTxnDate.getFullYear(), latestTxnDate.getMonth(), 1)
  const pnlIsCurrentMonth = pnlMonthStart.getFullYear() === today.getFullYear() && pnlMonthStart.getMonth() === today.getMonth()
  const pnlMonthLabel = pnlMonthStart.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

  const monthPnl = await prisma.$queryRaw<{ direction: string; effective_category: string | null; total: bigint }[]>`
    SELECT t.direction,
           COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) AS effective_category,
           SUM(t.amount)::bigint AS total
    FROM bank_transaction t
    LEFT JOIN payee p ON p.id = t.payee_id
    WHERE t.org_id = ${org.id} AND t.txn_date >= ${pnlMonthStart}
    GROUP BY t.direction, effective_category`

  let totalAP = 0
  let openCount = 0
  let overdueAmount = 0
  let dueThisWeek = 0
  let dueLater = 0
  let paidThisMonth = 0
  let paidThisMonthCount = 0
  let pendingReviewCount = 0

  const attention: Array<{ kind: string; title: string; sub: string; amount: number | null; href: string }> = []
  const upcoming: Array<{
    id: string; vendorName: string; number: string; amountRemaining: number; dueDate: string; status: string
  }> = []

  for (const inv of invoices) {
    const remaining = Number(inv.total - inv.amountPaid)

    if (['unpaid', 'partially_paid', 'overdue'].includes(inv.status)) {
      totalAP += remaining
      openCount++
      if (inv.status === 'overdue') {
        overdueAmount += remaining
      } else if (inv.dueDate) {
        const due = new Date(inv.dueDate)
        if (due >= today && due <= endOfWeek) dueThisWeek += remaining
        else if (due > endOfWeek) dueLater += remaining
      }
    }

    if (inv.status === 'paid' && inv.updatedAt >= startOfMonth) {
      paidThisMonth += Number(inv.total)
      paidThisMonthCount++
    }

    if (inv.status === 'pending_review') {
      pendingReviewCount++
      attention.push({
        kind: 'review',
        title: `${inv.number} · ${inv.vendor.name}`,
        sub: 'Extracted — confirm details',
        amount: remaining,
        href: `/invoices/${inv.id}`,
      })
    }

    if (inv.status === 'overdue' && inv.dueDate) {
      const daysOverdue = Math.floor((today.getTime() - new Date(inv.dueDate).getTime()) / 86400000)
      attention.push({
        kind: 'overdue',
        title: `${inv.number} · ${inv.vendor.name}`,
        sub: `Overdue by ${daysOverdue} day${daysOverdue !== 1 ? 's' : ''}`,
        amount: remaining,
        href: `/invoices/${inv.id}`,
      })
    }

    if (!['paid', 'pending_review'].includes(inv.status) && inv.dueDate) {
      upcoming.push({
        id: inv.id,
        vendorName: inv.vendor.name,
        number: inv.number,
        amountRemaining: remaining,
        dueDate: inv.dueDate.toISOString().split('T')[0],
        status: inv.status,
      })
    }
  }

  const suggestedHighCount = await prisma.matchSuggestion.count({
    where: {
      confidence: 'high',
      isAccepted: null,
      transaction: { orgId: org.id, matchState: 'suggested' },
    },
  })

  // Guided-workflow state: where the user is in statement → categorise →
  // invoices → match → income-confirmation.
  const [statementCount, needsCategoryCount, awaitingInvoice, creditReview] = await Promise.all([
    prisma.bankStatement.count({ where: { orgId: org.id } }),
    prisma.bankTransaction.count({
      where: {
        orgId: org.id,
        direction: 'debit',
        matchState: { in: ['unmatched', 'searching', 'suggested'] },
        category: null,
        OR: [{ payeeId: null }, { payee: { categoryConfirmed: false } }],
      },
    }),
    prisma.bankTransaction.aggregate({
      _count: true,
      _sum: { amount: true },
      where: {
        orgId: org.id,
        direction: 'debit',
        matchState: { in: ['unmatched', 'searching', 'suggested'] },
        OR: [
          { category: 'vendor_payment' },
          { AND: [{ category: null }, { payee: { categoryConfirmed: true, category: 'vendor_payment' } }] },
        ],
      },
    }),
    // Credit payees worth a decision — mirrors the Cash Flow review queue
    // (small already-bucketed customer UPI payees are excluded).
    prisma.$queryRaw<{ cnt: number }[]>`
      SELECT COUNT(*)::int AS cnt FROM (
        SELECT p.id
        FROM bank_transaction t JOIN payee p ON p.id = t.payee_id
        WHERE t.org_id = ${org.id} AND t.direction = 'credit' AND p.category_confirmed = false
        GROUP BY p.id, p.upi_id, p.category
        HAVING NOT (p.upi_id IS NOT NULL AND COALESCE(p.category, 'customer_receipt') = 'customer_receipt' AND SUM(t.amount) < 5000000)
      ) x`,
  ])
  const guide = {
    statementCount,
    needsCategoryCount,
    awaitingCount: awaitingInvoice._count,
    awaitingAmount: Number(awaitingInvoice._sum?.amount ?? 0),
    invoiceCount: invoices.length,
    creditReviewCount: creditReview[0]?.cnt ?? 0,
  }

  if (suggestedHighCount > 0) {
    attention.splice(pendingReviewCount, 0, {
      kind: 'match',
      title: `${suggestedHighCount} bank match${suggestedHighCount !== 1 ? 'es' : ''} awaiting approval`,
      sub: 'Reconciliation',
      amount: null,
      href: '/reconciliation',
    })
  }

  upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate))

  // This month's realized profit — cash basis, same convention as /cashflow.
  let revenueThisMonth = 0
  let spendThisMonth = 0
  for (const r of monthPnl) {
    const total = Number(r.total)
    if (r.direction === 'credit') {
      if (r.effective_category !== 'internal_transfer' && r.effective_category !== 'refund') revenueThisMonth += total
    } else if (r.effective_category !== 'internal_transfer' && r.effective_category !== 'owner_withdrawal') {
      spendThisMonth += total
    }
  }
  const profitThisMonth = revenueThisMonth - spendThisMonth

  const cashInBank = account?.balance != null ? Number(account.balance) : null
  const cashAsOf = account?.balanceAsOf ? account.balanceAsOf.toISOString().split('T')[0] : null

  const customCards = cardRows.map((c) => ({
    id: c.id,
    name: c.name,
    count: c.items.length,
    net: c.items.reduce((s, it) => s + (it.txn.direction === 'credit' ? Number(it.txn.amount) : -Number(it.txn.amount)), 0),
  }))

  return {
    summary: { totalAP, openCount, activeVendors, overdueAmount, dueThisWeek, dueLater, pendingReviewCount, unmatchedTxns, paidThisMonth, paidThisMonthCount },
    attention: attention.slice(0, 6),
    upcoming: upcoming.slice(0, 8),
    recentActivity,
    guide,
    snapshot: {
      cashInBank, cashAsOf, reconciledPct: health.resolvedPct, needsReviewCount: health.needsReviewCount,
      revenueThisMonth, profitThisMonth, pnlMonthLabel, pnlIsCurrentMonth,
    },
    customCards,
  }
}

type Guide = {
  statementCount: number
  needsCategoryCount: number
  awaitingCount: number
  awaitingAmount: number
  invoiceCount: number
  creditReviewCount: number
}

// The AP workflow as a checklist: each step reflects live data, so it doubles
// as onboarding for a new org and a "what's left" tracker for an active one.
function GuidedWorkflow({ g }: { g: Guide }) {
  const steps = [
    {
      title: 'Upload a bank statement',
      done: g.statementCount > 0,
      sub: g.statementCount > 0
        ? `${g.statementCount} statement${g.statementCount !== 1 ? 's' : ''} imported — upload new months as they arrive`
        : 'Import the XLSX/CSV from netbanking; duplicates are skipped automatically',
      href: '/reconciliation', cta: 'Upload',
    },
    {
      title: 'Categorise every payment',
      done: g.statementCount > 0 && g.needsCategoryCount === 0,
      sub: g.needsCategoryCount > 0
        ? `${g.needsCategoryCount.toLocaleString('en-IN')} payments still need a category — use “Categorise in bulk” to clear them fast`
        : 'Every payment has a category',
      href: '/reconciliation', cta: 'Categorise',
    },
    {
      title: 'Add vendor invoices',
      done: g.invoiceCount > 0 && g.awaitingCount === 0,
      sub: g.awaitingCount > 0
        ? `${g.awaitingCount.toLocaleString('en-IN')} vendor payments (${inr(g.awaitingAmount)}) are waiting for their invoices`
        : 'Upload bills so payments can be matched into vendor ledgers',
      href: '/upload', cta: 'Upload invoice',
    },
    {
      title: 'Match payments to invoices',
      done: g.invoiceCount > 0 && g.awaitingCount === 0,
      sub: g.awaitingCount > 0
        ? `${g.awaitingCount.toLocaleString('en-IN')} payments to move into vendor ledgers once their invoices exist`
        : 'Vendor ledgers are up to date',
      href: '/reconciliation', cta: 'Match',
    },
    {
      title: 'Confirm where your income comes from',
      done: g.creditReviewCount === 0,
      sub: g.creditReviewCount > 0
        ? `${g.creditReviewCount.toLocaleString('en-IN')} income sources to confirm — firms up revenue and profit`
        : 'Income sources confirmed',
      href: '/cashflow#review', cta: 'Confirm',
    },
  ]
  const doneCount = steps.filter((s) => s.done).length

  if (doneCount === steps.length) {
    return (
      <div style={{ marginBottom: 20, padding: '12px 18px', borderRadius: 10, background: '#e6f4ee', border: '1px solid #bfe4d3', fontSize: 12.5, color: '#1f8a5f' }}>
        Books are fully up to date — see <Link href="/cashflow" style={{ color: '#1f8a5f', fontWeight: 700 }}>Cash Flow</Link> for profit and cash position.
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 20, overflow: 'hidden' }}>
      <div style={{ padding: '13px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Getting your books complete</span>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{doneCount} of {steps.length} done</span>
      </div>
      <div>
        {steps.map((s, i) => (
          <div key={s.title} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderBottom: i < steps.length - 1 ? '1px solid var(--border3)' : 'none', opacity: s.done ? 0.62 : 1 }}>
            <span style={{
              width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, fontWeight: 700,
              background: s.done ? '#e6f4ee' : 'var(--brand-tint)',
              color: s.done ? '#1f8a5f' : 'var(--brand)',
            }}>
              {s.done ? '✓' : i + 1}
            </span>
            <span style={{ flex: 1, minWidth: 200 }}>
              <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--text)', textDecoration: s.done ? 'line-through' : 'none' }}>{s.title}</span>
              <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-muted)', marginTop: 1 }}>{s.sub}</span>
            </span>
            {!s.done && (
              <Link href={s.href} style={{ padding: '5px 12px', borderRadius: 6, fontSize: 11.5, fontWeight: 600, background: 'var(--brand)', color: '#fff', textDecoration: 'none', whiteSpace: 'nowrap' }}>
                {s.cta}
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

const kindDot: Record<string, string> = {
  paid: 'var(--dot-paid)',
  bank: 'var(--dot-bank)',
  pending: 'var(--dot-pending)',
  vendor: 'var(--dot-vendor)',
}

const attentionKindStyle: Record<string, { bg: string; color: string; label: string }> = {
  review: { bg: 'var(--warning-bg)', color: 'var(--warning-text)', label: 'REVIEW' },
  match: { bg: 'var(--brand-tint)', color: 'var(--brand)', label: 'MATCH' },
  overdue: { bg: 'var(--danger-bg)', color: 'var(--danger-text)', label: 'OVERDUE' },
}

export default async function DashboardPage() {
  const data = await getDashboardData()
  if (!data) redirect('/onboarding')

  const { summary, attention, upcoming, recentActivity, guide, snapshot, customCards } = data
  const asOfLabel = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  return (
    <div style={{ padding: '24px', maxWidth: 1100 }}>
      <div style={{ marginBottom: 20, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Dashboard</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Figures as of {asOfLabel} · <Link href="/finance" style={{ color: 'var(--brand)' }}>full breakdown in Finance Overview</Link></span>
      </div>

      {/* Financial Snapshot — the numbers an auditor or founder checks first, before any to-do list */}
      <div className="rg-summary" style={{ marginBottom: 20 }}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Cash in bank</div>
          <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--brand)' }}>
            {snapshot.cashInBank != null ? inr(snapshot.cashInBank) : '—'}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{snapshot.cashAsOf ? `balance as of ${snapshot.cashAsOf}` : 'no balance recorded'}</div>
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Total payables</div>
          <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)' }}>{inr(summary.totalAP)}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{summary.openCount} open invoices{summary.overdueAmount > 0 ? ` · ${inr(summary.overdueAmount)} overdue` : ''}</div>
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>
            {snapshot.pnlIsCurrentMonth ? 'Profit this month' : `Profit — ${snapshot.pnlMonthLabel}`}
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: snapshot.profitThisMonth >= 0 ? '#1f8a5f' : 'var(--danger-text)' }}>
            {(snapshot.profitThisMonth >= 0 ? '+' : '−') + inr(Math.abs(snapshot.profitThisMonth))}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
            {snapshot.pnlIsCurrentMonth ? `revenue ${inr(snapshot.revenueThisMonth)} minus spend, cash basis` : `latest month with data · revenue ${inr(snapshot.revenueThisMonth)}`}
          </div>
        </div>
        <Link
          href="/finance"
          style={{ background: snapshot.needsReviewCount > 0 ? 'var(--warning-bg)' : 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: `1px solid ${snapshot.needsReviewCount > 0 ? 'var(--warning-border)' : 'var(--border)'}`, textDecoration: 'none', display: 'block' }}
        >
          <div style={{ fontSize: 11.5, color: snapshot.needsReviewCount > 0 ? 'var(--warning-text)' : 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>Reconciliation health</div>
          <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: snapshot.needsReviewCount > 0 ? 'var(--warning-text)' : '#1f8a5f' }}>{snapshot.reconciledPct}%</div>
          <div style={{ fontSize: 10.5, color: snapshot.needsReviewCount > 0 ? 'var(--warning-text)' : 'var(--text-muted)', marginTop: 4 }}>
            {snapshot.needsReviewCount > 0 ? `${snapshot.needsReviewCount} debits still need review` : 'every debit is categorized or matched'}
          </div>
        </Link>
      </div>

      {/* Custom Cards */}
      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 20, overflow: 'hidden' }}>
        <div style={{ padding: '13px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Your custom cards</span>
          <Link href="/transactions" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--brand)', textDecoration: 'none' }}>+ Build a card</Link>
        </div>
        {customCards.length === 0 ? (
          <div style={{ padding: '18px 20px', fontSize: 12.5, color: 'var(--text-muted)' }}>
            No custom cards yet — pick any set of categorized transactions on the <Link href="/transactions" style={{ color: 'var(--brand)' }}>Build a Custom Card</Link> page and give it a name to track it here.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, padding: 16 }}>
            {customCards.map((c) => (
              <div key={c.id} style={{ background: 'var(--surface2)', border: '1px solid var(--border3)', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>{c.name}</span>
                  <DeleteCardButton cardId={c.id} />
                </div>
                <div style={{ fontSize: 18, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: c.net >= 0 ? '#1f8a5f' : 'var(--text)', marginTop: 6 }}>
                  {(c.net >= 0 ? '+' : '−') + inr(Math.abs(c.net))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{c.count} transaction{c.count !== 1 ? 's' : ''}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <GuidedWorkflow g={guide} />

      <div className="rg-stats" style={{ marginBottom: 24 }}>
        {[
          { label: 'Active vendors', value: summary.activeVendors, color: 'var(--text)', link: '/vendors' },
          { label: 'Pending review', value: summary.pendingReviewCount, color: summary.pendingReviewCount > 0 ? '#b5760f' : 'var(--text)', link: '/invoices?status=pending_review' },
          { label: 'Paid this month', value: summary.paidThisMonthCount, color: '#1f8a5f', link: '/invoices?status=paid' },
          { label: 'Txns to review', value: summary.unmatchedTxns, color: summary.unmatchedTxns > 0 ? '#2f5fd6' : 'var(--text)', link: '/reconciliation' },
        ].map((stat) => (
          <Link
            key={stat.label}
            href={stat.link}
            style={{ background: 'var(--surface)', borderRadius: 10, padding: '14px 18px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', textDecoration: 'none' }}
          >
            <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: stat.color }}>{stat.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{stat.label}</div>
          </Link>
        ))}
      </div>

      {attention.length > 0 ? (
        <div className="rg-2" style={{ marginBottom: 24 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '18px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Needs your attention</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {attention.map((item, i) => {
                const ks = attentionKindStyle[item.kind]
                return (
                  <Link key={i} href={item.href} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border3)', textDecoration: 'none' }}>
                    <span style={{ padding: '2px 6px', borderRadius: 4, background: ks.bg, color: ks.color, fontSize: 10, fontWeight: 700, flexShrink: 0 }}>{ks.label}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{item.sub}</div>
                    </div>
                    {item.amount !== null && (
                      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12.5, fontWeight: 600, color: 'var(--text)', flexShrink: 0 }}>
                        {inr(item.amount)}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>

          <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '18px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Recent activity</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recentActivity.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>No recent activity.</div>}
              {recentActivity.map((event) => (
                <div key={String(event.id)} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: kindDot[event.kind] ?? '#a3a8b5', marginTop: 4, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: 12.5, color: 'var(--text)' }}>{event.message}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                      {new Date(event.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ background: 'var(--surface)', borderRadius: 12, padding: '18px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 24 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Recent activity</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recentActivity.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>No recent activity.</div>}
            {recentActivity.map((event) => (
              <div key={String(event.id)} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: kindDot[event.kind] ?? '#a3a8b5', marginTop: 4, flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text)' }}>{event.message}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                    {new Date(event.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border3)' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Upcoming payments</span>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                {['Vendor', 'Invoice #', 'Amount remaining', 'Due date', 'Status'].map((h) => (
                  <th key={h} style={{ padding: '8px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {upcoming.map((row) => (
                <tr key={row.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text)' }}>{row.vendorName}</td>
                  <td style={{ padding: '10px 16px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: 'var(--text-mid)' }}>
                    <Link href={`/invoices/${row.id}`} style={{ color: 'var(--brand)', textDecoration: 'none' }}>{row.number && row.number.trim() ? row.number : '(no number)'}</Link>
                  </td>
                  <td style={{ padding: '10px 16px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{inr(row.amountRemaining)}</td>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{formatDate(row.dueDate)}</td>
                  <td style={{ padding: '10px 16px' }}>
                    <Chip status={row.status as 'unpaid' | 'overdue' | 'partially_paid'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
