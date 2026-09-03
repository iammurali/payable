import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

// Creates a custom dashboard card from an explicit, user-picked set of bank
// transactions (see /transactions). Membership is a frozen snapshot, not a
// live filter — see the schema comment on DashboardCard for why.
export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json().catch(() => ({}))
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const txnIds: string[] = Array.isArray(body?.txnIds) ? body.txnIds.filter((id: unknown) => typeof id === 'string') : []

    if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
    if (txnIds.length === 0) return NextResponse.json({ error: 'Select at least one transaction' }, { status: 400 })

    // Only accept transactions that actually belong to this org — a card must
    // never be able to pull in another org's data.
    const owned = await prisma.bankTransaction.findMany({
      where: { id: { in: txnIds }, orgId: org.id },
      select: { id: true },
    })
    if (owned.length === 0) return NextResponse.json({ error: 'None of the selected transactions were found' }, { status: 400 })

    const card = await prisma.$transaction(async (tx) => {
      const created = await tx.dashboardCard.create({ data: { orgId: org.id, name } })
      await tx.dashboardCardTxn.createMany({
        data: owned.map((t) => ({ cardId: created.id, txnId: t.id })),
      })
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user?.id,
          kind: 'dashboard_card',
          entityType: 'dashboard_card',
          entityId: created.id,
          message: `Custom card "${name}" created from ${owned.length} transaction${owned.length !== 1 ? 's' : ''}`,
        },
      })
      return created
    })

    return NextResponse.json({ id: card.id, name: card.name, count: owned.length })
  } catch (e) {
    console.error('[dashboard-cards] create failed', e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
