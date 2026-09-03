import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { amount, paidOn, txnId } = body

    if (!amount || !paidOn) {
      return NextResponse.json({ error: 'amount and paidOn are required' }, { status: 400 })
    }

    const inv = await prisma.invoice.findUnique({ where: { id } })
    if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const newAmountPaid = inv.amountPaid + BigInt(amount)

    const dateStr = new Date(paidOn).toLocaleDateString('en-IN', {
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

    await prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          orgId: org.id,
          vendorId: inv.vendorId,
          invoiceId: id,
          txnId: txnId ?? null,
          amount: BigInt(amount),
          paidOn: new Date(paidOn),
          recordedBy: user?.id,
        },
      })

      await tx.invoice.update({
        where: { id },
        data: {
          amountPaid: newAmountPaid,
          status: newStatus as InvoiceStatus,
          paidVia: `Manual · ${dateStr}`,
        },
      })

      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'paid',
          entityType: 'invoice',
          entityId: id,
          message: `Payment of ₹${(amount / 100).toLocaleString('en-IN')} recorded for invoice ${inv.number}`,
        },
      })
    })

    return NextResponse.json({ success: true, status: newStatus })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
