import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const txn = await prisma.bankTransaction.findUnique({ where: { id } })
    if (!txn) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    await prisma.$transaction(async (tx) => {
      await tx.bankTransaction.update({
        where: { id },
        data: { matchState: 'ignored' },
      })

      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'bank',
          entityType: 'transaction',
          entityId: id,
          message: `Bank transaction "${txn.description}" marked as ignored (non-AP)`,
        },
      })
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
