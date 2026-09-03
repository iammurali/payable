export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { Prisma } from '@/app/generated/prisma/client'
import { DEBIT_CATEGORIES, CREDIT_CATEGORIES, labelFor } from '@/lib/categories'
import { TransactionPicker, type PickerTxn } from '@/components/TransactionPicker'

const RESULT_CAP = 300

type SearchParams = {
  category?: string
  direction?: string
  q?: string
  from?: string
  to?: string
}

async function getTransactions(orgId: string, sp: SearchParams) {
  const conditions = [
    Prisma.sql`t.org_id = ${orgId}`,
    // Only already-categorized transactions are selectable — this tool is for
    // building cards from settled data, not for triaging what's still pending.
    Prisma.sql`COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) IS NOT NULL`,
  ]
  if (sp.direction === 'debit' || sp.direction === 'credit') {
    conditions.push(Prisma.sql`t.direction = ${sp.direction}`)
  }
  if (sp.category) {
    conditions.push(Prisma.sql`COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) = ${sp.category}`)
  }
  if (sp.from) {
    conditions.push(Prisma.sql`t.txn_date >= ${sp.from}::date`)
  }
  if (sp.to) {
    conditions.push(Prisma.sql`t.txn_date <= ${sp.to}::date`)
  }
  if (sp.q?.trim()) {
    const like = `%${sp.q.trim()}%`
    conditions.push(Prisma.sql`(t.description ILIKE ${like} OR p.name ILIKE ${like})`)
  }

  const where = Prisma.join(conditions, ' AND ')

  const rows = await prisma.$queryRaw<{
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
           COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category) AS category
    FROM bank_transaction t
    LEFT JOIN payee p ON p.id = t.payee_id
    WHERE ${where}
    ORDER BY t.txn_date DESC, t.created_at DESC
    LIMIT ${RESULT_CAP + 1}`

  const truncated = rows.length > RESULT_CAP
  return {
    truncated,
    rows: rows.slice(0, RESULT_CAP).map((r) => ({
      id: r.id,
      date: r.txn_date.toISOString().split('T')[0],
      description: r.description,
      payeeName: r.payee_name,
      direction: r.direction,
      category: r.category ?? 'other',
      amount: Number(r.amount),
    })) satisfies PickerTxn[],
  }
}

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const org = await getDefaultOrg()
  if (!org) redirect('/onboarding')
  const sp = await searchParams

  const { rows, truncated } = await getTransactions(org.id, sp)
  const categories = [...DEBIT_CATEGORIES, ...CREDIT_CATEGORIES].filter((c, i, arr) => arr.indexOf(c) === i)

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Build a Custom Card</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: '4px 0 0' }}>
          Select already-categorized transactions and save them as a named card on your Dashboard — the selection is a fixed
          snapshot, so the number stays traceable even as new transactions come in later.
        </p>
      </div>

      <form
        method="GET"
        style={{
          display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16,
          background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px',
        }}
      >
        <select name="category" defaultValue={sp.category ?? ''} style={selectStyle}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{labelFor(c)}</option>)}
        </select>
        <select name="direction" defaultValue={sp.direction ?? ''} style={selectStyle}>
          <option value="">Debit &amp; credit</option>
          <option value="debit">Debit (out)</option>
          <option value="credit">Credit (in)</option>
        </select>
        <input type="date" name="from" defaultValue={sp.from ?? ''} style={selectStyle} />
        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>to</span>
        <input type="date" name="to" defaultValue={sp.to ?? ''} style={selectStyle} />
        <input type="text" name="q" defaultValue={sp.q ?? ''} placeholder="Search description or payee…" style={{ ...selectStyle, flex: 1, minWidth: 180 }} />
        <button type="submit" style={{ padding: '7px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}>
          Filter
        </button>
      </form>

      {truncated && (
        <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', fontSize: 12, color: 'var(--warning-text)' }}>
          Showing the most recent {RESULT_CAP} matches — narrow the filters above to see older ones.
        </div>
      )}

      <TransactionPicker transactions={rows} />
    </div>
  )
}

const selectStyle: React.CSSProperties = {
  padding: '6px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--border)',
  background: 'var(--surface2)', color: 'var(--text)',
}
