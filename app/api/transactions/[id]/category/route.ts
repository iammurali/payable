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

    const body = await req.json()
    const { category, applyToPayee } = body as { category: string; applyToPayee?: boolean }
    if (!category || !isValidCategory(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }

    const txn = await prisma.bankTransaction.findUnique({ where: { id }, include: { payee: true } })
    if (!txn || txn.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    await prisma.$transaction(async (tx) => {
      await tx.bankTransaction.update({ where: { id }, data: { category } })

      if (applyToPayee && txn.payeeId) {
        await tx.payee.update({
          where: { id: txn.payeeId },
          data: { category, categoryConfirmed: true },
        })
      }

      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'bank',
          entityType: 'bank_transaction',
          entityId: id,
          message: applyToPayee && txn.payee
            ? `${txn.payee.name} categorised as ${CATEGORY_LABELS[category]} (rule saved)`
            : `Bank transaction categorised as ${CATEGORY_LABELS[category]}`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
