import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'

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
