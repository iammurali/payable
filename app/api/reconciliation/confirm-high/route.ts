import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { acceptSuggestion, suggestionInclude } from '@/lib/reconcile'

export async function POST() {
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const highSuggestions = await prisma.matchSuggestion.findMany({
      where: {
        confidence: 'high',
        isAccepted: null,
        OR: [{ invoiceId: { not: null } }, { paymentId: { not: null } }],
        transaction: { orgId: org.id, matchState: 'suggested' },
      },
      include: suggestionInclude,
    })

    await prisma.$transaction(async (tx) => {
      for (const sugg of highSuggestions) {
        await acceptSuggestion(tx, org.id, user?.id ?? null, sugg)
      }
    })

    return NextResponse.json({ confirmed: highSuggestions.length })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
