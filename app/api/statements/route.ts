import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { findMatch } from '@/lib/matching'
import { parseDescription } from '@/lib/parseDescription'
import { autoCategory } from '@/lib/categorize'
import { payeeKey } from '@/lib/payees'
import { parse } from 'csv-parse/sync'
import * as XLSX from 'xlsx'
import { auditorBlocked } from '@/lib/auth-guard'

type RawRow = { date: Date; description: string; debitAmt: number; creditAmt: number }

// Account details printed above the transaction table — used to verify the
// statement belongs to the company account before anything is imported.
type StatementMeta = { accountNumber: string | null; ifsc: string | null; bankName: string | null; holderName: string | null }

function excelSerialToDate(serial: number): Date {
  const d = XLSX.SSF.parse_date_code(serial)
  return new Date(Date.UTC(d.y, d.m - 1, d.d))
}

function parseXlsx(buffer: ArrayBuffer): { rows: RawRow[]; meta: StatementMeta } {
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

  // The preamble rows hold label/value pairs in adjacent cells
  // (e.g. "Account Number" | "7780160011").
  const meta: StatementMeta = { accountNumber: null, ifsc: null, bankName: null, holderName: null }
  const metaLabels: Record<string, keyof StatementMeta> = {
    'account number': 'accountNumber',
    'ifsc code': 'ifsc',
    'bank name': 'bankName',
    'a/c holder name': 'holderName',
  }
  for (let i = 0; i < headerIdx; i++) {
    const row = raw[i]
    if (!row) continue
    for (let j = 0; j < row.length - 1; j++) {
      const field = metaLabels[String(row[j] ?? '').trim().toLowerCase()]
      if (field && row[j + 1] != null && meta[field] === null) meta[field] = String(row[j + 1]).trim()
    }
  }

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
  return { rows, meta }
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
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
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
    let meta: StatementMeta | null = null
    try {
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const parsed = parseXlsx(await file.arrayBuffer())
        rows = parsed.rows
        meta = parsed.meta
      } else {
        rows = parseCsv(await file.text())
      }
    } catch {
      return NextResponse.json({ error: 'Could not parse file' }, { status: 400 })
    }

    if (rows.length === 0) return NextResponse.json({ error: 'No transactions found' }, { status: 400 })

    const companyAcct = await prisma.companyBankAccount.findFirst({ where: { orgId: org.id } })
    if (!companyAcct) return NextResponse.json({ error: 'No company account' }, { status: 404 })

    // Reject a statement that belongs to a different account than the one on
    // file — an easy mistake when downloading from netbanking. Only enforceable
    // when the file carries account details (CSV exports usually don't).
    const stmtAcctDigits = meta?.accountNumber?.replace(/\D/g, '') || null
    const acctMismatch = stmtAcctDigits && companyAcct.last4 && !stmtAcctDigits.endsWith(companyAcct.last4)
    const ifscMismatch =
      meta?.ifsc && companyAcct.ifsc && meta.ifsc.toUpperCase() !== companyAcct.ifsc.trim().toUpperCase()
    if (acctMismatch || ifscMismatch) {
      const found = [
        meta?.bankName,
        stmtAcctDigits ? `account ending ${stmtAcctDigits.slice(-4)}` : null,
        meta?.ifsc ? `IFSC ${meta.ifsc}` : null,
      ].filter(Boolean).join(', ')
      return NextResponse.json(
        {
          error: `This statement is for a different bank account (${found}). Your company account is ${companyAcct.bankName} ending ${companyAcct.last4}${companyAcct.ifsc ? `, IFSC ${companyAcct.ifsc}` : ''}. Nothing was imported.`,
        },
        { status: 400 }
      )
    }

    // Build period label from actual transaction date range
    const dates = rows.map((r) => r.date).filter((d) => !isNaN(d.getTime()))
    const minDate = new Date(Math.min(...dates.map((d) => d.getTime())))
    const maxDate = new Date(Math.max(...dates.map((d) => d.getTime())))
    const periodLabel =
      minDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) +
      (minDate.getMonth() !== maxDate.getMonth()
        ? ' – ' + maxDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
        : '')

    // Re-uploading an overlapping period must not double-import. A row is a
    // duplicate when an identical line (date + direction + amount + narration)
    // already exists — counted as a multiset, so two genuinely identical
    // payments inside ONE file (same payee, same day, same amount) still import.
    const existing = await prisma.bankTransaction.findMany({
      where: { orgId: org.id, txnDate: { gte: minDate, lte: maxDate } },
      select: { txnDate: true, description: true, amount: true, direction: true },
    })
    const lineKey = (date: Date, direction: string, amount: bigint | number, description: string) =>
      `${date.toISOString().slice(0, 10)}|${direction}|${amount}|${description}`
    const existingCount = new Map<string, number>()
    for (const t of existing) {
      const k = lineKey(t.txnDate, t.direction, t.amount, t.description)
      existingCount.set(k, (existingCount.get(k) ?? 0) + 1)
    }
    const seenCount = new Map<string, number>()
    const newRows: RawRow[] = []
    let skipped = 0
    for (const row of rows) {
      const direction = row.creditAmt > 0 ? 'credit' : 'debit'
      const amount = direction === 'credit' ? row.creditAmt : row.debitAmt
      const k = lineKey(row.date, direction, amount, row.description)
      const seen = (seenCount.get(k) ?? 0) + 1
      seenCount.set(k, seen)
      if (seen <= (existingCount.get(k) ?? 0)) skipped++
      else newRows.push(row)
    }
    if (newRows.length === 0) {
      return NextResponse.json(
        { error: `All ${rows.length} transactions in this file (${periodLabel}) were already imported — nothing new to add.` },
        { status: 409 }
      )
    }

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

    for (const row of newRows) {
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

    return NextResponse.json({ success: true, imported: newRows.length, skipped, periodLabel })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
