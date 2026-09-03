import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const vendor = await prisma.vendor.findUnique({
      where: { id },
      include: {
        bankAccounts: { where: { active: true } },
        invoices: { include: { vendor: true }, orderBy: { createdAt: 'desc' } },
      },
    })
    if (!vendor) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    let outstanding = BigInt(0)
    let overdue = BigInt(0)
    let openInvoiceCount = 0

    for (const inv of vendor.invoices) {
      if (!['paid', 'pending_review'].includes(inv.status)) {
        const rem = inv.total - inv.amountPaid
        outstanding += rem
        openInvoiceCount++
        if (inv.status === 'overdue') overdue += rem
      }
    }

    const upcoming = outstanding - overdue

    return NextResponse.json({
      id: vendor.id,
      name: vendor.name,
      gstin: vendor.gstin,
      email: vendor.email,
      phone: vendor.phone,
      active: vendor.active,
      outstanding: Number(outstanding),
      overdue: Number(overdue),
      upcoming: Number(upcoming),
      openInvoiceCount,
      accounts: vendor.bankAccounts.map((a) => ({
        id: a.id,
        bankName: a.bankName,
        last4: a.last4,
        ifsc: a.ifsc,
        nickname: a.nickname,
        addedAt: a.addedAt.toISOString().split('T')[0],
        isPrimary: a.isPrimary,
        active: a.active,
      })),
      invoices: vendor.invoices.map((inv) => ({
        id: inv.id,
        number: inv.number,
        vendorId: inv.vendorId,
        vendorName: vendor.name,
        issueDate: inv.issueDate.toISOString().split('T')[0],
        dueDate: inv.dueDate ? inv.dueDate.toISOString().split('T')[0] : null,
        total: Number(inv.total),
        amountPaid: Number(inv.amountPaid),
        amountRemaining: Number(inv.total - inv.amountPaid),
        status: inv.status,
      })),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Currently only GSTIN is editable here — added so an invoice can be flagged
// as an ITC risk (Finance Overview) with an actual way to fix it, rather than
// a dead end (vendor GSTIN could previously only be set at creation time).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })
    const { id } = await params

    const body = await req.json().catch(() => ({}))
    if (typeof body?.gstin !== 'string') {
      return NextResponse.json({ error: 'gstin is required' }, { status: 400 })
    }
    const gstin = body.gstin.trim().toUpperCase() || null

    const vendor = await prisma.vendor.findFirst({ where: { id, orgId: org.id } })
    if (!vendor) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const updated = await prisma.vendor.update({ where: { id }, data: { gstin } })

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        kind: 'vendor',
        entityType: 'vendor',
        entityId: vendor.id,
        message: gstin ? `GSTIN set for ${vendor.name}` : `GSTIN cleared for ${vendor.name}`,
      },
    })

    return NextResponse.json({ id: updated.id, gstin: updated.gstin })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
