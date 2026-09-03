import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { acceptSuggestion, suggestionInclude } from '@/lib/reconcile'
import { Prisma } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST() {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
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

    // Each suggestion commits independently — one duplicate (e.g. this batch
    // overlapping with someone confirming the same line individually) must not
    // roll back everything else that was legitimately new in the batch.
    let confirmed = 0
    let skipped = 0
    for (const sugg of highSuggestions) {
      try {
        await prisma.$transaction(async (tx) => {
          // Re-check inside the loop: an earlier item in this same batch, or a
          // concurrent request, may have already confirmed this transaction.
          const fresh = await tx.bankTransaction.findUnique({ where: { id: sugg.txnId }, select: { matchState: true } })
          if (fresh?.matchState === 'confirmed') { skipped++; return }
          await acceptSuggestion(tx, org.id, user?.id ?? null, sugg)
          confirmed++
        })
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          skipped++
          continue
        }
        throw e
      }
    }

    return NextResponse.json({ confirmed, skipped })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
