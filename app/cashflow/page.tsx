export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr, inrCompact } from '@/lib/money'
import { labelFor, colorFor } from '@/lib/categories'
import { CreditSourceReview, type ReviewPayee } from '@/components/cashflow/CreditSourceReview'

type DebitRow = { month: string; category: string; confirmed: boolean; count: number; total: bigint }
type CreditRow = { month: string; source: string; count: number; total: bigint }
type CreditPayeeRow = {
  id: string | null
  name: string | null
  upi_id: string | null
  category: string | null
  category_confirmed: boolean | null
  count: number
  total: bigint
}

const SOURCE_META: Record<string, { label: string; color: string; sub: string }> = {
  gateway: { label: 'Payment gateways', color: '#2a5fd0', sub: 'Settlements from Razorpay, Easebuzz, Google Pay etc.' },
  marketplace: { label: 'Marketplaces & COD', color: '#0f766e', sub: 'Sales income remitted by Shiprocket, Flipkart, Meesho, couriers' },
  customer_upi: { label: 'Customer UPI', color: '#2a7a48', sub: 'Direct UPI collections from customers' },
  internal: { label: 'Internal transfers', color: '#6b7280', sub: 'Own-account movements — not revenue' },
  other: { label: 'Other credits', color: '#b45309', sub: 'Refunds and unclassified inflows' },
}
const SOURCE_ORDER = ['gateway', 'marketplace', 'customer_upi', 'other', 'internal']

async function getCashflowData() {
  const org = await getDefaultOrg()
  if (!org) return null

  // Effective category mirrors lib/payees.ts effectiveCategory():
  // per-txn override > confirmed payee rule > keyword suggestion > payee suggestion.
  const [debits, credits, creditPayees] = await Promise.all([
    prisma.$queryRaw<DebitRow[]>`
      SELECT to_char(t.txn_date, 'YYYY-MM') AS month,
             COALESCE(t.category,
                      CASE WHEN p.category_confirmed THEN p.category END,
                      t.auto_category, p.category, 'uncategorized') AS category,
             (t.category IS NOT NULL OR (p.category_confirmed AND p.category IS NOT NULL)) AS confirmed,
             COUNT(*)::int AS count,
             SUM(t.amount)::bigint AS total
      FROM bank_transaction t
      LEFT JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id} AND t.direction = 'debit'
      GROUP BY 1, 2, 3`,
    prisma.$queryRaw<CreditRow[]>`
      SELECT to_char(t.txn_date, 'YYYY-MM') AS month,
             CASE
               WHEN COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END,
                             t.auto_category, p.category) = 'aggregator_receipt' THEN 'gateway'
               WHEN COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END,
                             t.auto_category, p.category) = 'marketplace_remittance' THEN 'marketplace'
               WHEN COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END,
                             t.auto_category, p.category) = 'internal_transfer' THEN 'internal'
               WHEN COALESCE(t.party_upi_id, p.upi_id) IS NOT NULL THEN 'customer_upi'
               ELSE 'other'
             END AS source,
             COUNT(*)::int AS count,
             SUM(t.amount)::bigint AS total
      FROM bank_transaction t
      LEFT JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id} AND t.direction = 'credit'
      GROUP BY 1, 2`,
    prisma.$queryRaw<CreditPayeeRow[]>`
      SELECT p.id, p.name, p.upi_id, p.category, p.category_confirmed,
             COUNT(*)::int AS count,
             SUM(t.amount)::bigint AS total
      FROM bank_transaction t
      LEFT JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id} AND t.direction = 'credit'
      GROUP BY p.id, p.name, p.upi_id, p.category, p.category_confirmed
      ORDER BY SUM(t.amount) DESC
      LIMIT 40`,
  ])

  const months = Array.from(new Set([...debits, ...credits].map((r) => r.month))).sort()

  // Spending matrix: category -> month -> { total, unconfirmed }
  const spend = new Map<string, { byMonth: Map<string, { total: number; unconfirmed: number }>; total: number; unconfirmed: number; count: number; unconfirmedCount: number }>()
  for (const r of debits) {
    let row = spend.get(r.category)
    if (!row) {
      row = { byMonth: new Map(), total: 0, unconfirmed: 0, count: 0, unconfirmedCount: 0 }
      spend.set(r.category, row)
    }
    let cell = row.byMonth.get(r.month)
    if (!cell) {
      cell = { total: 0, unconfirmed: 0 }
      row.byMonth.set(r.month, cell)
    }
    const amt = Number(r.total)
    cell.total += amt
    row.total += amt
    row.count += r.count
    if (!r.confirmed) {
      cell.unconfirmed += amt
      row.unconfirmed += amt
      row.unconfirmedCount += r.count
    }
  }
  const spendRows = Array.from(spend.entries()).sort((a, b) => b[1].total - a[1].total)

  // Credits matrix: source -> month -> total
  const inflow = new Map<string, { byMonth: Map<string, number>; total: number; count: number }>()
  for (const r of credits) {
    let row = inflow.get(r.source)
    if (!row) {
      row = { byMonth: new Map(), total: 0, count: 0 }
      inflow.set(r.source, row)
    }
    row.byMonth.set(r.month, (row.byMonth.get(r.month) ?? 0) + Number(r.total))
    row.total += Number(r.total)
    row.count += r.count
  }

  const monthTotals = months.map((m) => {
    let credit = 0
    let debit = 0
    for (const r of credits) if (r.month === m) credit += Number(r.total)
    for (const r of debits) if (r.month === m) debit += Number(r.total)
    return { month: m, credit, debit }
  })

  const totalCredit = monthTotals.reduce((s, m) => s + m.credit, 0)
  const totalDebit = monthTotals.reduce((s, m) => s + m.debit, 0)

  // ── Realized profit (cash basis) ──────────────────────────────────────────
  // Revenue is every rupee received that isn't an own-account transfer or a
  // refund — so reclassifying a payee out of "internal transfer" (e.g. money the
  // owner confirms is income) makes it count automatically. Spend is every real
  // outflow, minus own-account transfers.
  const pnlCredits = await prisma.$queryRaw<{ role: string; total: bigint }[]>`
    SELECT CASE
             WHEN COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) = 'internal_transfer' THEN 'internal'
             WHEN COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) = 'refund' THEN 'refund'
             ELSE 'revenue'
           END AS role,
           SUM(t.amount)::bigint AS total
    FROM bank_transaction t LEFT JOIN payee p ON p.id = t.payee_id
    WHERE t.org_id = ${org.id} AND t.direction = 'credit'
    GROUP BY 1`
  let revenue = 0
  let internalIn = 0
  for (const r of pnlCredits) {
    if (r.role === 'revenue') revenue += Number(r.total)
    else if (r.role === 'internal') internalIn += Number(r.total)
  }
  let internalOut = 0
  let withdrawnOut = 0
  let uncategorizedSpend = 0
  for (const r of debits) {
    if (r.category === 'internal_transfer') internalOut += Number(r.total)
    // Profit withdrawals are the owner taking money out — not a business cost,
    // so they stay out of spending (and out of profit) but show as their own line.
    if (r.category === 'owner_withdrawal') withdrawnOut += Number(r.total)
    if (!r.confirmed) uncategorizedSpend += Number(r.total)
  }
  const businessSpend = totalDebit - internalOut - withdrawnOut
  const realizedProfit = revenue - businessSpend

  const account = await prisma.companyBankAccount.findFirst({
    where: { orgId: org.id },
    orderBy: { balanceAsOf: 'desc' },
  })
  const cashInBank = account?.balance != null ? Number(account.balance) : null
  const cashAsOf = account?.balanceAsOf ? account.balanceAsOf.toISOString().split('T')[0] : null

  const gatewayPayees = creditPayees.filter((p) => {
    const cat = p.category
    return cat === 'aggregator_receipt'
  })

  // Individual customer UPI payees are bucketed as "Customer UPI" by their UPI id
  // regardless of confirmation, so reviewing them wouldn't move any number — keep
  // the queue to payees where a decision changes the dashboard (or big UPI ones).
  const reviewCandidates = creditPayees
    .filter((p) => p.id && !p.category_confirmed && Number(p.total) > 0)
    .filter((p) => !(p.upi_id && (p.category ?? 'customer_receipt') === 'customer_receipt' && Number(p.total) < 5_000_000))
    .slice(0, 10)

  // Full sample narrations so the human can actually tell who the payee is —
  // the 10-char names the bank provides are not enough on their own.
  const sampleTxns = reviewCandidates.length
    ? await prisma.bankTransaction.findMany({
        where: { payeeId: { in: reviewCandidates.map((p) => p.id!) }, direction: 'credit' },
        orderBy: { txnDate: 'desc' },
        select: { payeeId: true, txnDate: true, description: true, amount: true },
      })
    : []
  const samplesByPayee = new Map<string, { date: string; description: string; amount: number }[]>()
  for (const t of sampleTxns) {
    const list = samplesByPayee.get(t.payeeId!) ?? []
    if (list.length < 2) {
      list.push({ date: t.txnDate.toISOString().split('T')[0], description: t.description, amount: Number(t.amount) })
      samplesByPayee.set(t.payeeId!, list)
    }
  }

  const unconfirmedCreditPayees: ReviewPayee[] = reviewCandidates.map((p) => ({
    id: p.id!,
    name: p.name ?? '(unnamed)',
    upiId: p.upi_id,
    category: p.category,
    count: p.count,
    total: Number(p.total),
    samples: samplesByPayee.get(p.id!) ?? [],
  }))

  const unidentified = creditPayees.find((p) => p.id === null)

  const debitReview = spendRows
    .filter(([, v]) => v.unconfirmed > 0)
    .map(([cat, v]) => ({ category: cat, amount: v.unconfirmed, count: v.unconfirmedCount }))
    .sort((a, b) => b.amount - a.amount)

  return {
    months,
    monthTotals,
    totalCredit,
    totalDebit,
    revenue,
    businessSpend,
    realizedProfit,
    internalIn,
    internalOut,
    withdrawnOut,
    uncategorizedSpend,
    cashInBank,
    cashAsOf,
    spendRows,
    inflow,
    gatewayPayees: gatewayPayees.map((p) => ({ name: p.name ?? '?', total: Number(p.total), confirmed: !!p.category_confirmed })),
    unconfirmedCreditPayees,
    unidentifiedCredits: unidentified ? { count: unidentified.count, total: Number(unidentified.total) } : null,
    debitReview,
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
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 12,
  color: 'var(--text)',
  textAlign: 'right',
  whiteSpace: 'nowrap',
}

function Card({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden', marginBottom: 20 }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {title}
      </div>
      {children}
    </div>
  )
}

export default async function CashflowPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const data = await getCashflowData()
  if (!data) redirect('/onboarding')

  const { tab = 'performance' } = await searchParams
  const activeTab = tab === 'inflow' ? 'inflow' : 'performance'

  const {
    months, monthTotals, totalDebit, revenue, businessSpend, realizedProfit,
    internalIn, internalOut, withdrawnOut, uncategorizedSpend, cashInBank, cashAsOf,
    spendRows, inflow, gatewayPayees, unconfirmedCreditPayees, unidentifiedCredits, debitReview,
  } = data
  const maxFlow = Math.max(...monthTotals.map((m) => Math.max(m.credit, m.debit)), 1)
  const internalNet = internalIn - internalOut
  const uncatPct = businessSpend > 0 ? Math.round((uncategorizedSpend / (totalDebit || 1)) * 100) : 0

  // 1. Calculate month-on-month data
  const monthlyData = months.map((m) => {
    let shipping = 0
    let vendor = 0
    let salary = 0
    let tax = 0
    let other = 0

    for (const [cat, row] of spendRows) {
      const cell = row.byMonth.get(m)
      const amt = cell ? cell.total : 0
      if (cat === 'shipping') {
        shipping += amt
      } else if (cat === 'vendor_payment') {
        vendor += amt
      } else if (cat === 'salary') {
        salary += amt
      } else if (cat === 'tax_payment') {
        tax += amt
      } else if (cat !== 'internal_transfer' && cat !== 'owner_withdrawal') {
        other += amt
      }
    }

    const totalExpense = shipping + vendor + salary + tax + other

    let gateway = 0
    let marketplace = 0
    let customerUpi = 0
    let otherInflow = 0

    for (const [source, row] of inflow) {
      const amt = row.byMonth.get(m) ?? 0
      if (source === 'gateway') {
        gateway += amt
      } else if (source === 'marketplace') {
        marketplace += amt
      } else if (source === 'customer_upi') {
        customerUpi += amt
      } else if (source !== 'internal') {
        otherInflow += amt
      }
    }

    const totalIncome = gateway + marketplace + customerUpi + otherInflow
    const netBalance = totalIncome - totalExpense

    return {
      month: m,
      shipping,
      vendor,
      salary,
      tax,
      other,
      totalExpense,
      gateway,
      marketplace,
      customerUpi,
      otherInflow,
      totalIncome,
      netBalance,
    }
  })

  // Period sums for simplified KPI Cards
  const periodTotalIncome = monthlyData.reduce((sum, d) => sum + d.totalIncome, 0)
  const periodTotalExpenses = monthlyData.reduce((sum, d) => sum + d.totalExpense, 0)
  const periodNetBalance = periodTotalIncome - periodTotalExpenses
  const netPositive = periodNetBalance >= 0

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Cash Flow</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
          Month-wise spending and collections from reconciled bank statements · {monthLabel(months[0])} – {monthLabel(months[months.length - 1])}
        </p>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Total Income', value: inr(periodTotalIncome), color: '#2a7a48', sub: 'Total cash received across all months' },
          { label: 'Total Expenses', value: inr(periodTotalExpenses), color: 'var(--text)', sub: 'Total cash spent across all months' },
          { label: 'Net Cash Flow', value: (netPositive ? '+' : '−') + inr(Math.abs(periodNetBalance)), color: netPositive ? '#2a7a48' : 'var(--danger-text)', sub: 'Total Income − Total Expenses', strong: true },
          { label: cashInBank != null ? 'Cash in Bank' : 'Cash in Bank', value: cashInBank != null ? inr(cashInBank) : '—', color: 'var(--brand)', sub: cashAsOf ? `Balance as of ${cashAsOf}` : 'No balance recorded', strong: true },
        ].map((c) => (
          <div key={c.label} style={{ background: 'var(--surface)', borderRadius: 12, padding: '16px 20px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>{c.label}</div>
            <div style={{ fontSize: 21, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: c.color, letterSpacing: '-0.3px' }}>{c.value}</div>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>{c.sub}</div>
          </div>
        ))}
      </div>

      {/* E-commerce Cash Flow Guide */}
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20, lineHeight: 1.6, background: 'var(--surface2)', border: '1px solid var(--border3)', borderRadius: 8, padding: '12px 16px' }}>
        <strong style={{ color: 'var(--text-mid)', fontWeight: 600 }}>E-commerce Cash Flow Guide</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginTop: 8 }}>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--text-mid)' }}>📈 Total Income</div>
            <div style={{ fontSize: 11, marginTop: 2 }}>Money deposited into your account from payment gateways (prepaid orders/UPI) and marketplaces/couriers (COD remittances). Excludes own-account transfers.</div>
          </div>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--text-mid)' }}>🚚 Shipping &amp; Vendors</div>
            <div style={{ fontSize: 11, marginTop: 2 }}>Payments to logistics partners (Delhivery, Shiprocket) and manufacturers/suppliers for product stock (COGS).</div>
          </div>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--text-mid)' }}>💼 Salary &amp; Taxes</div>
            <div style={{ fontSize: 11, marginTop: 2 }}>Wages paid to employees/contractors and GST or Income Tax payments made to the government.</div>
          </div>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--text-mid)' }}>⚖️ Net Balance</div>
            <div style={{ fontSize: 11, marginTop: 2 }}>Your real cash buffer: <strong style={{ color: '#2a7a48' }}>Total Income − Total Expenses</strong>. Shows if your business added cash or burned cash that month.</div>
          </div>
        </div>
        {uncategorizedSpend > 0 && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border3)', fontSize: 11.5 }}>
            ⚠️ <strong style={{ color: '#9a6212', fontWeight: 600 }}>Provisional Data</strong>: {inr(uncategorizedSpend)} of spend ({uncatPct < 1 ? 'under 1' : uncatPct}%) is still on a suggested category. Confirm it in <Link href="/reconciliation" style={{ color: 'var(--brand)' }}>Bank Reconciliation</Link> to secure final figures.
          </div>
        )}
      </div>

      {/* Monthly Chart */}
      <Card title={<span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Monthly Inflow vs Outflow</span>}>
        <div className="chart-scroll">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 18, padding: '20px 24px 10px', height: 170 }}>
            {monthTotals.map((m) => (
              <div key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flex: 1, width: '100%', justifyContent: 'center', height: '100%' }}>
                  {[
                    { value: m.credit, color: '#2a7a48', name: 'Credits' },
                    { value: m.debit, color: '#2a5fd0', name: 'Spend' },
                  ].map((bar) => (
                    <div key={bar.name} title={`${bar.name} ${inr(bar.value)}`}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 3 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, fontFamily: "'JetBrains Mono', monospace", color: 'var(--text-mid)', whiteSpace: 'nowrap' }}>
                        {inrCompact(bar.value)}
                      </span>
                      <div style={{ width: 26, borderRadius: '4px 4px 0 0', background: bar.color, opacity: 0.85, minHeight: 3, height: `calc((100% - 18px) * ${bar.value / maxFlow})` }} />
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>{monthLabel(m.month)}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 16, padding: '0 24px 14px', fontSize: 11.5, color: 'var(--text-muted)' }}>
          <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: '#2a7a48', marginRight: 5 }} />Total Income</span>
          <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: '#2a5fd0', marginRight: 5 }} />Total Expenses</span>
        </div>
      </Card>

      {/* Tabs bar */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--border)' }}>
        {[
          { key: 'performance', label: 'Expenses & Performance' },
          { key: 'inflow', label: 'Income Breakdown' },
          { key: 'breakdown', label: 'Categories & Sources' },
        ].map(({ key, label }) => (
          <Link key={key} href={`/cashflow?tab=${key}`}
            style={{
              padding: '8px 16px', textDecoration: 'none',
              borderBottom: activeTab === key ? '2px solid var(--brand)' : '2px solid transparent',
              color: activeTab === key ? 'var(--brand)' : 'var(--text-muted)',
              fontWeight: activeTab === key ? 700 : 400, fontSize: 13, cursor: 'pointer', marginBottom: -1,
            }}>
            {label}
          </Link>
        ))}
      </div>

      {activeTab === 'performance' && (
        <Card
          title={
            <>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Month-on-Month Performance</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Month-wise breakdown of primary expenses and net cash differences</span>
            </>
          }
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>Month</th>
                  <th style={th}>Shipping</th>
                  <th style={th}>Vendor Payments</th>
                  <th style={th}>Salaries</th>
                  <th style={th}>Taxes</th>
                  <th style={th}>Other Expenses</th>
                  <th style={th}>Total Expenses</th>
                  <th style={th}>Total Income</th>
                  <th style={th}>Net Balance</th>
                </tr>
              </thead>
              <tbody>
                {monthlyData.map((d) => {
                  const isNetPos = d.netBalance >= 0
                  return (
                    <tr key={d.month} style={{ borderBottom: '1px solid var(--border3)' }}>
                      <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)', whiteSpace: 'nowrap', textAlign: 'left' }}>
                        {monthLabel(d.month)}
                      </td>
                      <td style={tdNum}>{d.shipping > 0 ? inr(d.shipping) : '–'}</td>
                      <td style={tdNum}>{d.vendor > 0 ? inr(d.vendor) : '–'}</td>
                      <td style={tdNum}>{d.salary > 0 ? inr(d.salary) : '–'}</td>
                      <td style={tdNum}>{d.tax > 0 ? inr(d.tax) : '–'}</td>
                      <td style={tdNum}>{d.other > 0 ? inr(d.other) : '–'}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{inr(d.totalExpense)}</td>
                      <td style={{ ...tdNum, color: '#2a7a48', fontWeight: 600 }}>{inr(d.totalIncome)}</td>
                      <td style={{ ...tdNum, fontWeight: 700, color: isNetPos ? '#2a7a48' : 'var(--danger-text)' }}>
                        <span style={{
                          padding: '2px 8px', borderRadius: 6,
                          background: isNetPos ? '#e9f6ee' : 'var(--danger-bg)',
                          fontSize: 11.5
                        }}>
                          {(isNetPos ? '+' : '−') + inr(Math.abs(d.netBalance))}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {activeTab === 'inflow' && (
        <Card
          title={
            <>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Income Inflow Breakdown</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Month-wise cash collections from gateways, COD marketplaces, and customer UPI</span>
            </>
          }
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  <th style={{ ...th, textAlign: 'left' }}>Month</th>
                  <th style={th}>Payment Gateways</th>
                  <th style={th}>Marketplaces &amp; COD</th>
                  <th style={th}>Customer UPI</th>
                  <th style={th}>Other Inflows</th>
                  <th style={th}>Total Income</th>
                </tr>
              </thead>
              <tbody>
                {monthlyData.map((d) => (
                  <tr key={d.month} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      {monthLabel(d.month)}
                    </td>
                    <td style={tdNum}>{d.gateway > 0 ? inr(d.gateway) : '–'}</td>
                    <td style={tdNum}>{d.marketplace > 0 ? inr(d.marketplace) : '–'}</td>
                    <td style={tdNum}>{d.customerUpi > 0 ? inr(d.customerUpi) : '–'}</td>
                    <td style={tdNum}>{d.otherInflow > 0 ? inr(d.otherInflow) : '–'}</td>
                    <td style={{ ...tdNum, color: '#2a7a48', fontWeight: 600 }}>{inr(d.totalIncome)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {unidentifiedCredits && (
            <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
              * {unidentifiedCredits.count} credit{unidentifiedCredits.count !== 1 ? 's' : ''} totalling {inr(unidentifiedCredits.total)} could not be tied to a payee (narration unparseable) and are counted under their UPI/other bucket.
            </div>
          )}
        </Card>
      )}

      {activeTab === 'breakdown' && (
        <>
          {/* Spending by category */}
          <Card
            title={
              <>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Spending by category</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>debits · effective category (confirmed rules + suggestions)</span>
              </>
            }
          >
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--surface2)' }}>
                    <th style={{ ...th, textAlign: 'left' }}>Category</th>
                    {months.map((m) => (
                      <th key={m} style={th}>{monthLabel(m)}</th>
                    ))}
                    <th style={th}>Total</th>
                    <th style={th}>Confirmed</th>
                  </tr>
                </thead>
                <tbody>
                  {spendRows.map(([cat, row]) => {
                    const meta = colorFor(cat)
                    const label = labelFor(cat)
                    const pctConfirmed = row.total > 0 ? Math.round(((row.total - row.unconfirmed) / row.total) * 100) : 100
                    return (
                      <tr key={cat} style={{ borderBottom: '1px solid var(--border3)' }}>
                        <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)', whiteSpace: 'nowrap', textAlign: 'left' }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: meta.color, marginRight: 8 }} />
                          {label}
                          <span style={{ color: 'var(--text-muted)', fontSize: 11, marginLeft: 6 }}>{row.count}</span>
                        </td>
                        {months.map((m) => {
                          const cell = row.byMonth.get(m)
                          return (
                            <td key={m} style={{ ...tdNum, color: cell ? 'var(--text)' : 'var(--text-muted)' }} title={cell && cell.unconfirmed > 0 ? `${inr(cell.unconfirmed)} unconfirmed` : undefined}>
                              {cell ? inr(cell.total) : '–'}
                              {cell && cell.unconfirmed > 0 && <span style={{ color: '#9a6212' }}> *</span>}
                            </td>
                          )
                        })}
                        <td style={{ ...tdNum, fontWeight: 600 }}>{inr(row.total)}</td>
                        <td style={{ ...tdNum, color: pctConfirmed < 80 ? '#9a6212' : '#2a7a48' }}>{pctConfirmed}%</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
              * includes amounts whose category is a suggestion not yet confirmed by you — confirm them in{' '}
              <Link href="/reconciliation" style={{ color: 'var(--brand)' }}>Bank Reconciliation</Link>.
            </div>
          </Card>

          {/* Credits by source */}
          <Card
            title={
              <>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Credits by source</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>payment gateways · customer UPI · other inflows</span>
              </>
            }
          >
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--surface2)' }}>
                    <th style={{ ...th, textAlign: 'left' }}>Source</th>
                    {months.map((m) => (
                      <th key={m} style={th}>{monthLabel(m)}</th>
                    ))}
                    <th style={th}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {SOURCE_ORDER.filter((s) => inflow.has(s)).map((s) => {
                    const row = inflow.get(s)!
                    const meta = SOURCE_META[s]
                    return (
                      <tr key={s} style={{ borderBottom: '1px solid var(--border3)' }}>
                        <td style={{ padding: '9px 12px', fontSize: 12.5, color: 'var(--text)', textAlign: 'left' }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: meta.color, marginRight: 8 }} />
                          {meta.label}
                          <span style={{ color: 'var(--text-muted)', fontSize: 11, marginLeft: 6 }}>{row.count}</span>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 16 }}>
                            {s === 'gateway' && gatewayPayees.length > 0
                              ? gatewayPayees.map((g) => `${g.name.trim()} ${inr(g.total)}`).join(' · ')
                              : meta.sub}
                          </div>
                        </td>
                        {months.map((m) => (
                          <td key={m} style={{ ...tdNum, color: row.byMonth.has(m) ? 'var(--text)' : 'var(--text-muted)' }}>
                            {row.byMonth.has(m) ? inr(row.byMonth.get(m)!) : '–'}
                          </td>
                        ))}
                        <td style={{ ...tdNum, fontWeight: 600 }}>{inr(row.total)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {unidentifiedCredits && (
              <div style={{ padding: '10px 20px', fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--border3)' }}>
                * {unidentifiedCredits.count} credit{unidentifiedCredits.count !== 1 ? 's' : ''} totalling {inr(unidentifiedCredits.total)} could not be tied to a payee (narration unparseable) and are counted under their UPI/other bucket.
              </div>
            )}
          </Card>
        </>
      )}

      {/* Human-in-the-loop: review panels */}
      <div id="review" className="rg-2" style={{ alignItems: 'start' }}>
        <CreditSourceReview payees={unconfirmedCreditPayees} />

        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '16px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Spend needing category review</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 12 }}>
            These debit amounts use suggested categories. Confirm payees or match transactions in Bank Reconciliation to firm up the numbers above.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {debitReview.length === 0 && <div style={{ fontSize: 12.5, color: '#2a7a48' }}>All spending categories confirmed — nothing to review.</div>}
            {debitReview.map((r) => {
              const meta = colorFor(r.category)
              const label = labelFor(r.category)
              return (
                <Link
                  key={r.category}
                  href="/reconciliation"
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border3)', textDecoration: 'none' }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: meta.color, flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 12.5, color: 'var(--text)' }}>
                    {label} <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{r.count} txns</span>
                  </span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, fontWeight: 600, color: '#9a6212' }}>{inr(r.amount)}</span>
                </Link>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
