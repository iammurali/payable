import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const vendors = await prisma.vendor.findMany({
      where: { orgId: org.id },
      include: {
        bankAccounts: { where: { active: true } },
        invoices: true,
      },
    })

    const items = vendors.map((v) => {
      let outstanding = BigInt(0)
      let openInvoiceCount = 0
      for (const inv of v.invoices) {
        if (!['paid', 'pending_review'].includes(inv.status)) {
          outstanding += inv.total - inv.amountPaid
          openInvoiceCount++
        }
      }
      return {
        id: v.id,
        name: v.name,
        gstin: v.gstin,
        email: v.email,
        phone: v.phone,
        accountCount: v.bankAccounts.length,
        outstanding: Number(outstanding),
        openInvoiceCount,
        active: v.active,
      }
    })

    items.sort((a, b) => b.outstanding - a.outstanding)

    return NextResponse.json({ items })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { name, gstin, email, phone, accounts } = body

    if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })

    const vendor = await prisma.vendor.create({
      data: {
        orgId: org.id,
        name,
        gstin: gstin || null,
        email: email || null,
        phone: phone || null,
      },
    })

    if (accounts && Array.isArray(accounts)) {
      for (const acct of accounts) {
        await prisma.vendorBankAccount.create({
          data: {
            vendorId: vendor.id,
            bankName: acct.bankName,
            last4: acct.last4,
            ifsc: acct.ifsc || null,
            nickname: acct.nickname || null,
            isPrimary: acct.isPrimary ?? false,
          },
        })
      }
    }

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        kind: 'vendor',
        entityType: 'vendor',
        entityId: vendor.id,
        message: `New vendor ${name} added`,
      },
    })

    return NextResponse.json({ id: vendor.id })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
