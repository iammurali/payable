import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'

export async function POST() {
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const highSuggestions = await prisma.matchSuggestion.findMany({
      where: {
        confidence: 'high',
        isAccepted: null,
        invoiceId: { not: null },
        transaction: { orgId: org.id, matchState: 'suggested' },
      },
      include: {
        transaction: true,
        invoice: true,
      },
    })

    await prisma.$transaction(async (tx) => {
      for (const sugg of highSuggestions) {
        if (!sugg.invoice || !sugg.invoiceId) continue

        const inv = sugg.invoice
        const newAmountPaid = inv.amountPaid + sugg.transaction.amount
        const dateStr = sugg.transaction.txnDate.toLocaleDateString('en-IN', {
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

        await tx.payment.create({
          data: {
            orgId: org.id,
            invoiceId: sugg.invoiceId,
            txnId: sugg.txnId,
            amount: sugg.transaction.amount,
            paidOn: sugg.transaction.txnDate,
            recordedBy: user?.id,
          },
        })

        await tx.invoice.update({
          where: { id: sugg.invoiceId },
          data: {
            amountPaid: newAmountPaid,
            status: newStatus as InvoiceStatus,
            paidVia: `Statement · ${dateStr}`,
          },
        })

        await tx.bankTransaction.update({
          where: { id: sugg.txnId },
          data: { matchState: 'confirmed' },
        })

        await tx.matchSuggestion.update({
          where: { id: sugg.id },
          data: { isAccepted: true },
        })

        await tx.auditEvent.create({
          data: {
            orgId: org.id,
            actorId: user?.id,
            kind: 'paid',
            entityType: 'invoice',
            entityId: sugg.invoiceId,
            message: `Invoice ${inv.number} marked Paid via statement match (bulk confirm)`,
          },
        })
      }
    })

    return NextResponse.json({ confirmed: highSuggestions.length })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
