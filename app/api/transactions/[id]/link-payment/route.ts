import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

// Associate a bank transaction with an already-recorded payment. Invoice totals
// were applied when the payment was recorded, so this only links and confirms.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json().catch(() => ({}))
    let paymentId: string | undefined = body.paymentId

    const txn = await prisma.bankTransaction.findUnique({
      where: { id },
      include: { suggestions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    })
    if (!txn || txn.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    if (!paymentId) paymentId = txn.suggestions[0]?.paymentId ?? undefined
    if (!paymentId) return NextResponse.json({ error: 'paymentId required' }, { status: 400 })

    const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { invoice: true } })
    if (!payment || payment.orgId !== org.id) {
      return NextResponse.json({ error: 'Payment not found' }, { status: 404 })
    }
    if (payment.txnId) {
      return NextResponse.json({ error: 'Payment already linked to a bank transaction' }, { status: 409 })
    }

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: paymentId }, data: { txnId: id } })
      await tx.bankTransaction.update({ where: { id }, data: { matchState: 'confirmed' } })
      const sugg = txn.suggestions[0]
      if (sugg?.paymentId === paymentId) {
        await tx.matchSuggestion.update({ where: { id: sugg.id }, data: { isAccepted: true } })
      }
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'payment',
          entityId: paymentId,
          message: `Recorded payment${payment.invoice ? ` for ${payment.invoice.number}` : ''} linked to bank statement`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
