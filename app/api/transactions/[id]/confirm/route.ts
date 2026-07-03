import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { acceptSuggestion, suggestionInclude } from '@/lib/reconcile'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const txn = await prisma.bankTransaction.findUnique({
      where: { id },
      include: {
        suggestions: { orderBy: { createdAt: 'desc' }, take: 1, include: suggestionInclude },
      },
    })
    if (!txn) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const sugg = txn.suggestions[0]
    if (!sugg || (!sugg.invoiceId && !sugg.paymentId)) {
      return NextResponse.json({ error: 'No suggestion to confirm' }, { status: 400 })
    }

    await prisma.$transaction(async (tx) => {
      await acceptSuggestion(tx, org.id, user?.id ?? null, sugg)
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
