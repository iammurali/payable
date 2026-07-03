import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { acceptSuggestion, suggestionInclude } from '@/lib/reconcile'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { invoiceId } = body
    if (!invoiceId) return NextResponse.json({ error: 'invoiceId required' }, { status: 400 })

    const txn = await prisma.bankTransaction.findUnique({ where: { id } })
    if (!txn) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } })
    if (!inv) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })

    await prisma.$transaction(async (tx) => {
      const sugg = await tx.matchSuggestion.create({
        data: { txnId: id, invoiceId, confidence: 'high', reason: 'Manually matched' },
        include: suggestionInclude,
      })
      await acceptSuggestion(tx, org.id, user?.id ?? null, sugg)
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
