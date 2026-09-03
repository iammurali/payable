import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { isValidCategory, labelFor } from '@/lib/categories'
import { auditorBlocked } from '@/lib/auth-guard'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { category, applyToPayee, vendorId } = body as { category: string; applyToPayee?: boolean; vendorId?: string | null }
    if (!category || !isValidCategory(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }

    const txn = await prisma.bankTransaction.findUnique({ where: { id }, include: { payee: true } })
    if (!txn || txn.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    if (vendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } })
      if (!vendor || vendor.orgId !== org.id) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 })
    }

    await prisma.$transaction(async (tx) => {
      await tx.bankTransaction.update({ where: { id }, data: { category } })

      if (applyToPayee && txn.payeeId) {
        await tx.payee.update({
          where: { id: txn.payeeId },
          data: { category, categoryConfirmed: true },
        })
      }

      // A vendor link always lives on the payee, never on the raw transaction —
      // a narration with no identifiable party (no UPI id / party name) never
      // got one at import time, so provision a one-off payee scoped to this
      // single transaction now, rather than leaving "link vendor" a dead end.
      if (vendorId !== undefined) {
        if (txn.payeeId) {
          await tx.payee.update({ where: { id: txn.payeeId }, data: { vendorId } })
        } else if (vendorId) {
          const payee = await tx.payee.create({
            data: {
              orgId: org.id,
              key: `txn:${id}`,
              name: txn.partyName ?? txn.description.slice(0, 48),
              upiId: txn.partyUpiId,
              category,
              categoryConfirmed: true,
              vendorId,
            },
          })
          await tx.bankTransaction.update({ where: { id }, data: { payeeId: payee.id } })
        }
      }

      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'bank',
          entityType: 'bank_transaction',
          entityId: id,
          message: applyToPayee && txn.payee
            ? `${txn.payee.name} categorised as ${labelFor(category)} (rule saved)`
            : `Bank transaction categorised as ${labelFor(category)}`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
