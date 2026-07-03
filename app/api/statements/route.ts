import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { findMatch } from '@/lib/matching'
import { parseDescription } from '@/lib/parseDescription'
import { autoCategory } from '@/lib/categorize'
import { payeeKey } from '@/lib/payees'
import { parse } from 'csv-parse/sync'
import * as XLSX from 'xlsx'

type RawRow = { date: Date; description: string; debitAmt: number; creditAmt: number }

function excelSerialToDate(serial: number): Date {
  const d = XLSX.SSF.parse_date_code(serial)
  return new Date(Date.UTC(d.y, d.m - 1, d.d))
}

function parseXlsx(buffer: ArrayBuffer): RawRow[] {
  const wb = XLSX.read(buffer, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const raw = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, { header: 1, raw: true })

  // Find header row by looking for "Txn Date" in first column
  let headerIdx = -1
  for (let i = 0; i < raw.length; i++) {
    if (String(raw[i]?.[0] ?? '').trim() === 'Txn Date') {
      headerIdx = i
      break
    }
  }
  if (headerIdx === -1) throw new Error('Header row not found in XLSX')

  const rows: RawRow[] = []
  for (let i = headerIdx + 1; i < raw.length; i++) {
    const row = raw[i]
    if (!row) continue
    const debitAmt = row[3] != null ? Math.round(Number(row[3]) * 100) : 0
    const creditAmt = row[4] != null ? Math.round(Number(row[4]) * 100) : 0
    if (debitAmt === 0 && creditAmt === 0) continue

    const dateVal = row[0]
    let date: Date
    if (typeof dateVal === 'number') {
      date = excelSerialToDate(dateVal)
    } else {
      date = new Date(String(dateVal))
      if (isNaN(date.getTime())) continue
    }

    rows.push({ date, description: String(row[1] ?? '').trim(), debitAmt, creditAmt })
  }
  return rows
}

function parseCsv(text: string): RawRow[] {
  const records: Record<string, string>[] = parse(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  })
  return records.map((row) => {
    const dateStr = row['Date'] || row['date'] || row['DATE'] || ''
    const desc = row['Description'] || row['description'] || row['Narration'] || ''
    const amtStr = row['Amount'] || row['amount'] || '0'
    const typeVal = (row['Type'] || row['type'] || row['Direction'] || 'debit').toLowerCase()
    const amt = Math.round(parseFloat(amtStr.replace(/[^0-9.]/g, '')) * 100)
    const isCredit = typeVal.includes('credit')
    return {
      date: new Date(dateStr) || new Date(),
      description: desc,
      debitAmt: isCredit ? 0 : amt,
      creditAmt: isCredit ? amt : 0,
    }
  })
}

export async function POST(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const formData = await req.formData()
    const file = formData.get('file')
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    const name = file.name.toLowerCase()
    let rows: RawRow[]
    try {
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        rows = parseXlsx(await file.arrayBuffer())
      } else {
        rows = parseCsv(await file.text())
      }
    } catch {
      return NextResponse.json({ error: 'Could not parse file' }, { status: 400 })
    }

    if (rows.length === 0) return NextResponse.json({ error: 'No transactions found' }, { status: 400 })

    const companyAcct = await prisma.companyBankAccount.findFirst({ where: { orgId: org.id } })
    if (!companyAcct) return NextResponse.json({ error: 'No company account' }, { status: 404 })

    // Build period label from actual transaction date range
    const dates = rows.map((r) => r.date).filter((d) => !isNaN(d.getTime()))
    const minDate = new Date(Math.min(...dates.map((d) => d.getTime())))
    const maxDate = new Date(Math.max(...dates.map((d) => d.getTime())))
    const periodLabel =
      minDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) +
      (minDate.getMonth() !== maxDate.getMonth()
        ? ' – ' + maxDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
        : '')

    const statement = await prisma.bankStatement.create({
      data: {
        orgId: org.id,
        companyAcctId: companyAcct.id,
        periodLabel,
        periodStart: minDate,
        periodEnd: maxDate,
        source: name.endsWith('.xlsx') || name.endsWith('.xls') ? 'xlsx' : 'csv',
      },
    })

    const openInvoices = await prisma.invoice.findMany({
      where: { orgId: org.id, status: { in: ['unpaid', 'partially_paid', 'overdue'] } },
      include: { vendor: true },
    })
    const openForMatching = openInvoices.map((inv) => ({
      id: inv.id,
      total: Number(inv.total),
      amountPaid: Number(inv.amountPaid),
      vendorName: inv.vendor.name,
      number: inv.number,
      vendorId: inv.vendorId,
    }))

    // Manually recorded payments not yet linked to a statement line — candidates
    // for linking instead of creating a duplicate payment on confirm.
    const unlinkedPayments = await prisma.payment.findMany({
      where: { orgId: org.id, txnId: null },
      include: { vendor: true, invoice: true },
    })
    const LINK_WINDOW_MS = 7 * 24 * 3600 * 1000

    const payees = new Map(
      (await prisma.payee.findMany({ where: { orgId: org.id } })).map((p) => [p.key, p])
    )

    for (const row of rows) {
      const direction = row.creditAmt > 0 ? 'credit' : 'debit'
      const amount = direction === 'credit' ? row.creditAmt : row.debitAmt
      const parsed = parseDescription(row.description)
      const category = autoCategory(direction as 'debit' | 'credit', parsed, row.description)

      const key = payeeKey(parsed)
      let payee = key ? payees.get(key) ?? null : null
      if (key && !payee) {
        payee = await prisma.payee.create({
          data: {
            orgId: org.id,
            key,
            name: parsed.partyName ?? key,
            upiId: parsed.partyUpiId,
            category,
          },
        })
        payees.set(key, payee)
      }

      const txn = await prisma.bankTransaction.create({
        data: {
          orgId: org.id,
          statementId: statement.id,
          payeeId: payee?.id ?? null,
          txnDate: row.date,
          description: row.description,
          amount: BigInt(amount),
          direction,
          matchState: 'unmatched',
          txnType: parsed.txnType,
          partyName: parsed.partyName,
          partyUpiId: parsed.partyUpiId,
          autoCategory: category,
        },
      })

      if (direction !== 'debit' || amount <= 0) continue

      // A user-confirmed non-AP rule resolves the line — no matching needed.
      const ruleResolved =
        payee?.categoryConfirmed && payee.category && payee.category !== 'vendor_payment'
      if (ruleResolved) continue

      // Prefer linking to a payment already recorded in the app.
      const recorded = unlinkedPayments.find(
        (p) =>
          Number(p.amount) === amount &&
          Math.abs(p.paidOn.getTime() - row.date.getTime()) <= LINK_WINDOW_MS &&
          (!payee?.vendorId || p.vendorId === payee.vendorId)
      )
      if (recorded) {
        unlinkedPayments.splice(unlinkedPayments.indexOf(recorded), 1)
        await prisma.matchSuggestion.create({
          data: {
            txnId: txn.id,
            paymentId: recorded.id,
            invoiceId: recorded.invoiceId,
            confidence: 'high',
            reason: `Matches payment recorded on ${recorded.paidOn.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}${recorded.invoice ? ` for ${recorded.invoice.number}` : ''}`,
          },
        })
        await prisma.bankTransaction.update({ where: { id: txn.id }, data: { matchState: 'suggested' } })
        continue
      }

      // Payees linked to a vendor only match that vendor's open invoices.
      const pool = payee?.vendorId
        ? openForMatching.filter((inv) => inv.vendorId === payee.vendorId)
        : openForMatching
      const match = findMatch(row.description, amount, pool)
      if (match) {
        await prisma.matchSuggestion.create({
          data: { txnId: txn.id, invoiceId: match.invoiceId, confidence: match.confidence, reason: match.reason },
        })
        // Low-confidence hints are stored but the line still needs triage.
        if (match.confidence !== 'low') {
          await prisma.bankTransaction.update({ where: { id: txn.id }, data: { matchState: 'suggested' } })
        }
      }
    }

    return NextResponse.redirect(new URL('/reconciliation', req.url))
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
