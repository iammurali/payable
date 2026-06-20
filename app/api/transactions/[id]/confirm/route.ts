import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const txn = await prisma.bankTransaction.findUnique({
      where: { id },
      include: { suggestions: { orderBy: { createdAt: 'desc' }, take: 1, include: { invoice: true } } },
    })
    if (!txn) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const sugg = txn.suggestions[0]
    if (!sugg?.invoiceId || !sugg.invoice) {
      return NextResponse.json({ error: 'No suggestion to confirm' }, { status: 400 })
    }

    const inv = sugg.invoice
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
      await tx2.payment.create({
        data: {
          orgId: org.id,
          invoiceId: sugg.invoiceId!,
          txnId: id,
          amount: txn.amount,
          paidOn: txn.txnDate,
          recordedBy: user?.id,
        },
      })

      await tx2.invoice.update({
        where: { id: sugg.invoiceId! },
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

      await tx2.matchSuggestion.update({
        where: { id: sugg.id },
        data: { isAccepted: true },
      })

      await tx2.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'invoice',
          entityId: sugg.invoiceId!,
          message: `Invoice ${inv.number} marked Paid via statement match`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
