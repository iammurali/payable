import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const statement = await prisma.bankStatement.findFirst({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
    })
    if (!statement) return NextResponse.json({ stats: { matched: 0, total: 0, needsReview: 0, pct: 0 }, transactions: [] })

    const txns = await prisma.bankTransaction.findMany({
      where: { statementId: statement.id },
      include: {
        suggestions: {
          include: { invoice: { include: { vendor: true } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { txnDate: 'desc' },
    })

    const total = txns.length
    const matched = txns.filter((t) => t.matchState === 'confirmed').length
    const ignored = txns.filter((t) => t.matchState === 'ignored').length
    const needsReview = total - matched - ignored
    const pct = total > 0 ? Math.round((matched / total) * 100) : 0

    const transactions = txns.map((txn) => {
      const sugg = txn.suggestions[0] ?? null
      return {
        id: txn.id,
        date: txn.txnDate.toISOString().split('T')[0],
        description: txn.description,
        amount: Number(txn.amount),
        direction: txn.direction,
        matchState: txn.matchState,
        suggestion: sugg
          ? {
              invoiceNumber: sugg.invoice?.number ?? null,
              vendorName: sugg.invoice?.vendor.name ?? null,
              invoiceId: sugg.invoiceId,
              amount: sugg.invoice ? Number(sugg.invoice.total) : null,
              confidence: sugg.confidence,
              reason: sugg.reason,
              isAccepted: sugg.isAccepted,
            }
          : null,
      }
    })

    return NextResponse.json({ stats: { matched, total, needsReview, pct }, transactions })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
