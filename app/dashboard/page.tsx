export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { Chip } from '@/components/ui/Chip'
import { effectiveCategory } from '@/lib/payees'

async function getDashboardData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const today = new Date()
  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const endOfWeek = new Date(today)
  endOfWeek.setDate(today.getDate() + 7)
  const startOf3rdLastMonth = new Date(today.getFullYear(), today.getMonth() - 2, 1)

  const [invoices, activeVendors, unmatchedTxns, recentActivity, allTransactions] = await Promise.all([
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
    prisma.bankTransaction.findMany({
      where: { orgId: org.id, txnDate: { gte: startOf3rdLastMonth } },
      include: { payee: true },
    }),
  ])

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

  // Process month-on-month data for the last 3 months
  const monthsMap: Record<string, { revenue: number; adSpend: number; shipping: number }> = {}
  for (const t of allTransactions) {
    const month = t.txnDate.toISOString().substring(0, 7) // "YYYY-MM"
    if (!monthsMap[month]) {
      monthsMap[month] = { revenue: 0, adSpend: 0, shipping: 0 }
    }
    const category = effectiveCategory(t).category ?? 'uncategorized'
    const amt = Number(t.amount)

    if (t.direction === 'credit' && category !== 'internal_transfer') {
      monthsMap[month].revenue += amt
    } else if (t.direction === 'debit') {
      if (category === 'advertising') {
        monthsMap[month].adSpend += amt
      } else if (category === 'shipping') {
        monthsMap[month].shipping += amt
      }
    }
  }

  const sortedMonths = Object.keys(monthsMap).sort()
  const last3Months = sortedMonths.slice(-3)

  return {
    summary: { totalAP, openCount, activeVendors, overdueAmount, dueThisWeek, dueLater, pendingReviewCount, unmatchedTxns, paidThisMonth, paidThisMonthCount },
    attention: attention.slice(0, 6),
    upcoming: upcoming.slice(0, 8),
    recentActivity,
    guide,
    performance: {
      monthsMap,
      last3Months,
    },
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
      done: g.invoiceCount > 0,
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
      <div style={{ marginBottom: 20, padding: '12px 18px', borderRadius: 10, background: '#e9f6ee', border: '1px solid #c3e6d0', fontSize: 12.5, color: '#2a7a48' }}>
        Books are fully up to date — see <Link href="/cashflow" style={{ color: '#2a7a48', fontWeight: 700 }}>Cash Flow</Link> for profit and cash position.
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
              background: s.done ? '#e9f6ee' : 'var(--brand-tint)',
              color: s.done ? '#2a7a48' : 'var(--brand)',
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

function getPctChange(curr: number, prev: number): string {
  if (prev === 0) return curr > 0 ? '+100.0' : '0.0'
  const change = ((curr - prev) / prev) * 100
  const formatted = change.toFixed(1)
  return change >= 0 ? `+${formatted}` : `${formatted}`
}

export default async function DashboardPage() {
  const data = await getDashboardData()
  if (!data) redirect('/onboarding')

  const { summary, attention, upcoming, recentActivity, guide, performance } = data
  const { monthsMap, last3Months } = performance

  let latestMonth = ''
  let prevMonth = ''
  if (last3Months.length > 0) {
    latestMonth = last3Months[last3Months.length - 1]
  }
  if (last3Months.length > 1) {
    prevMonth = last3Months[last3Months.length - 2]
  }

  const hasComparisonData = !!(latestMonth && prevMonth)
  const latestData = hasComparisonData ? monthsMap[latestMonth] : { revenue: 0, adSpend: 0, shipping: 0 }
  const prevData = hasComparisonData ? monthsMap[prevMonth] : { revenue: 0, adSpend: 0, shipping: 0 }

  const revChange = hasComparisonData ? getPctChange(latestData.revenue, prevData.revenue) : '0.0'
  const adChange = hasComparisonData ? getPctChange(latestData.adSpend, prevData.adSpend) : '0.0'
  const shipChange = hasComparisonData ? getPctChange(latestData.shipping, prevData.shipping) : '0.0'

  const insights: string[] = []
  if (hasComparisonData) {
    const revPctVal = prevData.revenue === 0 ? (latestData.revenue > 0 ? 100 : 0) : ((latestData.revenue - prevData.revenue) / prevData.revenue) * 100
    const adPctVal = prevData.adSpend === 0 ? (latestData.adSpend > 0 ? 100 : 0) : ((latestData.adSpend - prevData.adSpend) / prevData.adSpend) * 100

    if (adPctVal < revPctVal) {
      insights.push("✅ Marketing Efficiency: Your revenue grew faster than your ad spend, indicating improving ad ROI!")
    } else if (adPctVal > revPctVal) {
      insights.push("⚠️ Marketing Burn: Your ad spend grew faster than your revenue. Review your campaign ROI.")
    }

    const prevShippingRatio = prevData.revenue === 0 ? 0 : prevData.shipping / prevData.revenue
    const latestShippingRatio = latestData.revenue === 0 ? 0 : latestData.shipping / latestData.revenue

    if (latestShippingRatio > prevShippingRatio) {
      insights.push("⚠️ Shipping Margin: Shipping costs rose as a percentage of revenue this month. Consider reviewing shipping zones or product pricing.")
    }
  }

  return (
    <div style={{ padding: '24px', maxWidth: 1100 }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Dashboard</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
          {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
        </p>
      </div>

      <GuidedWorkflow g={guide} />

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 20, padding: '20px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>Business Performance Insights</h2>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Month-on-Month Trend</span>
        </div>

        <div style={{ overflowX: 'auto', marginBottom: 20 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border3)' }}>
                <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Month</th>
                <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Revenue</th>
                <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Ad Spend</th>
                <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Shipping Costs</th>
              </tr>
            </thead>
            <tbody>
              {last3Months.map((m) => {
                const mData = monthsMap[m]
                return (
                  <tr key={m} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '10px 12px', fontSize: 12.5, color: 'var(--text)', fontWeight: 500 }}>
                      {new Date(m + '-02').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 12px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text)' }}>
                      {inr(mData.revenue)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 12px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text)' }}>
                      {inr(mData.adSpend)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 12px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text)' }}>
                      {inr(mData.shipping)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {hasComparisonData && (
          <div style={{ borderTop: '1px solid var(--border3)', paddingTop: 14, marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Latest Month Comparisons
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: 'var(--text)' }}>
              <div>Revenue: {inr(latestData.revenue)} ({revChange}% change from last month)</div>
              <div>Ad Spend: {inr(latestData.adSpend)} ({adChange}% change from last month)</div>
              <div>Shipping: {inr(latestData.shipping)} ({shipChange}% change from last month)</div>
            </div>
          </div>
        )}

        {insights.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
            {insights.map((insight, i) => {
              const isWarning = insight.startsWith('⚠️')
              const bg = isWarning ? 'var(--warning-bg)' : '#e9f6ee'
              const border = isWarning ? 'var(--warning-border)' : '#c3e6d0'
              const color = isWarning ? 'var(--warning-text)' : '#2a7a48'
              return (
                <div key={i} style={{ padding: '10px 14px', borderRadius: 8, background: bg, border: `1px solid ${border}`, color: color, fontSize: 12.5, fontWeight: 500 }}>
                  {insight}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="rg-summary" style={{ marginBottom: 20 }}>
        <div className="span-2" style={{ background: 'var(--surface)', borderRadius: 12, padding: '20px 24px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500 }}>Total Accounts Payable</div>
          <div style={{ fontSize: 28, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: 'var(--text)', letterSpacing: '-0.5px' }}>
            {inr(summary.totalAP)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{summary.openCount} open invoices</div>
        </div>

        <div style={{ background: 'var(--danger-bg)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--danger-border)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--danger-text)', fontWeight: 600, marginBottom: 5 }}>Overdue</div>
          <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: 'var(--danger-text)' }}>
            {inr(summary.overdueAmount)}
          </div>
        </div>

        <div style={{ background: 'var(--warning-bg)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--warning-border)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--warning-text)', fontWeight: 600, marginBottom: 5 }}>Due This Week</div>
          <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: 'var(--warning-text)' }}>
            {inr(summary.dueThisWeek)}
          </div>
        </div>
      </div>

      <div className="rg-stats" style={{ marginBottom: 24 }}>
        {[
          { label: 'Active vendors', value: summary.activeVendors, color: 'var(--text)', link: '/vendors' },
          { label: 'Pending review', value: summary.pendingReviewCount, color: summary.pendingReviewCount > 0 ? '#9a6212' : 'var(--text)', link: '/invoices?status=pending_review' },
          { label: 'Paid this month', value: summary.paidThisMonthCount, color: '#2a7a48', link: '/invoices?status=paid' },
          { label: 'Txns to review', value: summary.unmatchedTxns, color: summary.unmatchedTxns > 0 ? '#2a5fd0' : 'var(--text)', link: '/reconciliation' },
        ].map((stat) => (
          <Link
            key={stat.label}
            href={stat.link}
            style={{ background: 'var(--surface)', borderRadius: 10, padding: '14px 18px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', textDecoration: 'none' }}
          >
            <div style={{ fontSize: 22, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: stat.color }}>{stat.value}</div>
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
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, fontWeight: 600, color: 'var(--text)', flexShrink: 0 }}>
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
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: kindDot[event.kind] ?? '#9aa0aa', marginTop: 4, flexShrink: 0 }} />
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
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: kindDot[event.kind] ?? '#9aa0aa', marginTop: 4, flexShrink: 0 }} />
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
                  <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: 'var(--text-mid)' }}>
                    <Link href={`/invoices/${row.id}`} style={{ color: 'var(--brand)', textDecoration: 'none' }}>{row.number && row.number.trim() ? row.number : '(no number)'}</Link>
                  </td>
                  <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{inr(row.amountRemaining)}</td>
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
