import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { findMatch } from '@/lib/matching'
import { parse } from 'csv-parse/sync'

export async function POST(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const formData = await req.formData()
    const file = formData.get('file')
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    const text = await file.text()
    let records: Record<string, string>[]
    try {
      records = parse(text, { columns: true, skip_empty_lines: true, trim: true })
    } catch {
      return NextResponse.json({ error: 'Invalid CSV' }, { status: 400 })
    }

    const companyAcct = await prisma.companyBankAccount.findFirst({ where: { orgId: org.id } })
    if (!companyAcct) return NextResponse.json({ error: 'No company account' }, { status: 404 })

    const statement = await prisma.bankStatement.create({
      data: {
        orgId: org.id,
        companyAcctId: companyAcct.id,
        periodLabel: new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
        source: 'csv',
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
    }))

    for (const row of records) {
      const dateVal = row['Date'] || row['date'] || row['DATE']
      const desc = row['Description'] || row['description'] || row['DESCRIPTION'] || row['Narration'] || ''
      const amtStr = row['Amount'] || row['amount'] || row['AMOUNT'] || '0'
      const typeVal = (row['Type'] || row['type'] || row['Direction'] || row['direction'] || 'debit').toLowerCase()

      const amount = Math.round(parseFloat(amtStr.replace(/[^0-9.]/g, '')) * 100)
      const direction = typeVal.includes('credit') ? 'credit' : 'debit'

      let txnDate: Date
      try {
        txnDate = dateVal ? new Date(dateVal) : new Date()
      } catch {
        txnDate = new Date()
      }

      const txn = await prisma.bankTransaction.create({
        data: {
          orgId: org.id,
          statementId: statement.id,
          txnDate,
          description: desc,
          amount: BigInt(amount),
          direction,
          matchState: 'unmatched',
        },
      })

      if (direction === 'debit' && amount > 0) {
        const match = findMatch(desc, amount, openForMatching)
        if (match) {
          await prisma.matchSuggestion.create({
            data: {
              txnId: txn.id,
              invoiceId: match.invoiceId,
              confidence: match.confidence,
              reason: match.reason,
            },
          })
          await prisma.bankTransaction.update({
            where: { id: txn.id },
            data: { matchState: 'suggested' },
          })
        }
      }
    }

    return NextResponse.redirect(new URL('/reconciliation', req.url))
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
