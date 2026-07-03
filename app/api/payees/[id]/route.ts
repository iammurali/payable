import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { isValidCategory, CATEGORY_LABELS } from '@/lib/categories'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const payee = await prisma.payee.findUnique({ where: { id } })
    if (!payee || payee.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const body = await req.json()
    const { category, vendorId } = body as { category?: string; vendorId?: string | null }

    if (category !== undefined && !isValidCategory(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }
    if (vendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } })
      if (!vendor || vendor.orgId !== org.id) {
        return NextResponse.json({ error: 'Vendor not found' }, { status: 404 })
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.payee.update({
        where: { id },
        data: {
          ...(category !== undefined ? { category, categoryConfirmed: true } : {}),
          ...(vendorId !== undefined ? { vendorId } : {}),
        },
      })

      const parts: string[] = []
      if (category !== undefined) parts.push(`categorised as ${CATEGORY_LABELS[category]}`)
      if (vendorId !== undefined) parts.push(vendorId ? 'linked to vendor' : 'unlinked from vendor')
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'bank',
          entityType: 'payee',
          entityId: id,
          message: `Payee ${payee.name} ${parts.join(' and ')}`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
