import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

function buildTimeline(inv: {
  issueDate: Date
  dueDate: Date | null
  status: InvoiceStatus
  paidVia: string | null
}) {
  const timeline: Array<{ label: string; date: string }> = []
  timeline.push({ label: 'Uploaded & extracted', date: inv.issueDate.toISOString().split('T')[0] })
  if (inv.status !== 'pending_review') {
    timeline.push({ label: 'Confirmed — marked Unpaid', date: inv.issueDate.toISOString().split('T')[0] })
  }
  if (inv.status === 'overdue' && inv.dueDate) {
    timeline.push({ label: 'Became overdue', date: inv.dueDate.toISOString().split('T')[0] })
  }
  if (inv.status === 'partially_paid' && inv.paidVia) {
    timeline.push({ label: 'Partial payment recorded', date: inv.paidVia })
  }
  if (inv.status === 'paid' && inv.paidVia) {
    timeline.push({ label: 'Paid in full', date: inv.paidVia })
  }
  return timeline
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const inv = await prisma.invoice.findUnique({
      where: { id },
      include: {
        vendor: {
          include: {
            bankAccounts: { where: { isPrimary: true, active: true }, take: 1 },
          },
        },
      },
    })
    if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const primaryAccount = inv.vendor.bankAccounts[0] ?? null

    return NextResponse.json({
      id: inv.id,
      number: inv.number,
      status: inv.status,
      issueDate: inv.issueDate.toISOString().split('T')[0],
      dueDate: inv.dueDate ? inv.dueDate.toISOString().split('T')[0] : null,
      subtotal: Number(inv.subtotal),
      tax: Number(inv.tax),
      total: Number(inv.total),
      amountPaid: Number(inv.amountPaid),
      amountRemaining: Number(inv.total - inv.amountPaid),
      paidVia: inv.paidVia,
      source: inv.source,
      vendor: { id: inv.vendor.id, name: inv.vendor.name, gstin: inv.vendor.gstin },
      payToAccount: primaryAccount
        ? { bankName: primaryAccount.bankName, last4: primaryAccount.last4 }
        : null,
      timeline: buildTimeline(inv),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const inv = await prisma.invoice.findUnique({ where: { id } })
    if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const newTotal = body.total !== undefined ? BigInt(body.total) : inv.total
    const newSubtotal = body.subtotal !== undefined ? BigInt(body.subtotal) : inv.subtotal
    const newTax = body.tax !== undefined ? BigInt(body.tax) : inv.tax
    const newDueDate = body.dueDate ? new Date(body.dueDate) : inv.dueDate

    const newStatus = computeStatus({
      amountPaid: Number(inv.amountPaid),
      total: Number(newTotal),
      dueDate: newDueDate,
      confirmed: body.confirmed !== undefined ? body.confirmed : inv.status !== 'pending_review',
    })

    const updated = await prisma.invoice.update({
      where: { id },
      data: {
        number: body.number ?? inv.number,
        issueDate: body.issueDate ? new Date(body.issueDate) : inv.issueDate,
        dueDate: newDueDate,
        subtotal: newSubtotal,
        tax: newTax,
        total: newTotal,
        status: newStatus as InvoiceStatus,
      },
    })

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        actorId: user?.id,
        kind: 'pending',
        entityType: 'invoice',
        entityId: id,
        message: `Invoice ${updated.number} updated`,
      },
    })

    return NextResponse.json({ id: updated.id, status: updated.status })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const inv = await prisma.invoice.findUnique({ where: { id } })
    if (!inv || inv.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // Unlink extractions, clear match suggestions, delete payments, then delete invoice
    await prisma.$transaction([
      prisma.invoiceExtraction.updateMany({ where: { invoiceId: id }, data: { invoiceId: null, status: 'awaiting_review' } }),
      prisma.matchSuggestion.deleteMany({ where: { invoiceId: id } }),
      prisma.payment.deleteMany({ where: { invoiceId: id } }),
      prisma.invoice.delete({ where: { id } }),
    ])

    return NextResponse.json({ deleted: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
