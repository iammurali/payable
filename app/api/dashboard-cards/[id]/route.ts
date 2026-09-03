import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })
    const { id } = await params

    const card = await prisma.dashboardCard.findFirst({ where: { id, orgId: org.id } })
    if (!card) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // DashboardCardTxn rows cascade-delete with the card (onDelete: Cascade).
    await prisma.dashboardCard.delete({ where: { id } })

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        actorId: user?.id,
        kind: 'dashboard_card',
        entityType: 'dashboard_card',
        entityId: id,
        message: `Custom card "${card.name}" deleted`,
      },
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[dashboard-cards] delete failed', e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
