import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

// Apply an on-account payment to an invoice of the same vendor.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { invoiceId } = body as { invoiceId: string }
    if (!invoiceId) return NextResponse.json({ error: 'invoiceId required' }, { status: 400 })

    const payment = await prisma.payment.findUnique({ where: { id } })
    if (!payment || payment.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (payment.invoiceId) {
      return NextResponse.json({ error: 'Payment already allocated' }, { status: 409 })
    }

    const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } })
    if (!invoice || invoice.vendorId !== payment.vendorId) {
      return NextResponse.json({ error: 'Invoice not found for this vendor' }, { status: 404 })
    }

    const newAmountPaid = invoice.amountPaid + payment.amount
    const newStatus = computeStatus({
      amountPaid: Number(newAmountPaid),
      total: Number(invoice.total),
      dueDate: invoice.dueDate,
      confirmed: true,
    })
    const dateStr = payment.paidOn.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id }, data: { invoiceId } })
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { amountPaid: newAmountPaid, status: newStatus as InvoiceStatus, paidVia: `Manual · ${dateStr}` },
      })
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'invoice',
          entityId: invoiceId,
          message: `On-account payment of ₹${(Number(payment.amount) / 100).toLocaleString('en-IN')} allocated to invoice ${invoice.number}`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
