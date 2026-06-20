import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'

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

    const newAmountPaid = inv.amountPaid + txn.amount
    const dateStr = txn.txnDate.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })

    const newStatus = computeStatus({
      amountPaid: Number(newAmountPaid),
      total: Number(inv.total),
      dueDate: inv.dueDate,
      confirmed: true,
    })

    await prisma.$transaction(async (tx2) => {
      await tx2.matchSuggestion.create({
        data: {
          txnId: id,
          invoiceId,
          confidence: 'high',
          reason: 'Manually matched',
          isAccepted: true,
        },
      })

      await tx2.payment.create({
        data: {
          orgId: org.id,
          invoiceId,
          txnId: id,
          amount: txn.amount,
          paidOn: txn.txnDate,
          recordedBy: user?.id,
        },
      })

      await tx2.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: newAmountPaid,
          status: newStatus as InvoiceStatus,
          paidVia: `Statement · ${dateStr}`,
        },
      })

      await tx2.bankTransaction.update({
        where: { id },
        data: { matchState: 'confirmed' },
      })

      await tx2.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'invoice',
          entityId: invoiceId,
          message: `Invoice ${inv.number} matched and marked Paid via statement`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
