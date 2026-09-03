import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

// Record a payment to a vendor — allocated to an invoice, or on account.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const vendor = await prisma.vendor.findUnique({ where: { id } })
    if (!vendor || vendor.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const body = await req.json()
    const { amount, paidOn, invoiceId, confirmDuplicate } = body as {
      amount: number; paidOn: string; invoiceId?: string; confirmDuplicate?: boolean
    }
    if (!amount || amount <= 0 || !paidOn) {
      return NextResponse.json({ error: 'amount and paidOn are required' }, { status: 400 })
    }

    // Catch it before the money leaves rather than after: a payment of the
    // same amount to the same vendor within a few days is far more likely a
    // double-entry than a coincidence. Non-blocking — the user can confirm.
    if (!confirmDuplicate) {
      const windowStart = new Date(paidOn)
      windowStart.setDate(windowStart.getDate() - 3)
      const windowEnd = new Date(paidOn)
      windowEnd.setDate(windowEnd.getDate() + 3)
      const possibleDuplicate = await prisma.payment.findFirst({
        where: { vendorId: id, amount: BigInt(amount), paidOn: { gte: windowStart, lte: windowEnd } },
        orderBy: { paidOn: 'desc' },
      })
      if (possibleDuplicate) {
        return NextResponse.json(
          {
            duplicate: true,
            existing: { amount: Number(possibleDuplicate.amount), paidOn: possibleDuplicate.paidOn.toISOString().split('T')[0] },
          },
          { status: 409 },
        )
      }
    }

    const invoice = invoiceId ? await prisma.invoice.findUnique({ where: { id: invoiceId } }) : null
    if (invoiceId && (!invoice || invoice.vendorId !== id)) {
      return NextResponse.json({ error: 'Invoice not found for this vendor' }, { status: 404 })
    }

    await prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          orgId: org.id,
          vendorId: id,
          invoiceId: invoiceId ?? null,
          amount: BigInt(amount),
          paidOn: new Date(paidOn),
          recordedBy: user?.id,
        },
      })

      if (invoice) {
        const newAmountPaid = invoice.amountPaid + BigInt(amount)
        const newStatus = computeStatus({
          amountPaid: Number(newAmountPaid),
          total: Number(invoice.total),
          dueDate: invoice.dueDate,
          confirmed: true,
        })
        const dateStr = new Date(paidOn).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
        await tx.invoice.update({
          where: { id: invoiceId },
          data: { amountPaid: newAmountPaid, status: newStatus as InvoiceStatus, paidVia: `Manual · ${dateStr}` },
        })
      }

      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'vendor',
          entityId: id,
          message: invoice
            ? `Payment of ₹${(amount / 100).toLocaleString('en-IN')} recorded for invoice ${invoice.number}`
            : `On-account payment of ₹${(amount / 100).toLocaleString('en-IN')} recorded for ${vendor.name}`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
