import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { toRupees } from '@/lib/money'

function csvCell(value: string | number): string {
  let s = String(value)
  // Bank narrations are semi-external text — a description starting with
  // =/+/-/@ would execute as a formula if the CSV is opened in Excel/Sheets.
  // Prefixing with a leading apostrophe neutralizes it (standard CSV-injection
  // mitigation) without changing how the value displays.
  if (/^[=+\-@]/.test(s)) s = `'${s}`
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function GET() {
  const org = await getDefaultOrg()
  if (!org) return NextResponse.json({ error: 'No organisation found' }, { status: 404 })

  const rows = await prisma.$queryRaw<{
    txn_date: Date
    description: string
    payee_name: string | null
    direction: string
    category: string | null
    match_state: string
    amount: bigint
  }[]>`
    SELECT t.txn_date, t.description, p.name AS payee_name, t.direction, t.match_state,
           COALESCE(t.category, CASE WHEN p.category_confirmed THEN p.category END, t.auto_category, p.category, 'uncategorized') AS category,
           t.amount
    FROM bank_transaction t
    LEFT JOIN payee p ON p.id = t.payee_id
    WHERE t.org_id = ${org.id}
    ORDER BY t.txn_date ASC, t.created_at ASC`

  const header = ['Date', 'Description', 'Payee', 'Direction', 'Category', 'Match State', 'Amount (INR)']
  const lines = [header.join(',')]
  for (const r of rows) {
    lines.push([
      csvCell(r.txn_date.toISOString().split('T')[0]),
      csvCell(r.description),
      csvCell(r.payee_name ?? ''),
      csvCell(r.direction),
      csvCell(r.category ?? 'uncategorized'),
      csvCell(r.match_state),
      csvCell(toRupees(Number(r.amount)).toFixed(2)),
    ].join(','))
  }
  const csv = lines.join('\n')
  const filename = `payable-ledger-${new Date().toISOString().split('T')[0]}.csv`

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
}
