import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params

    const sugg = await prisma.matchSuggestion.findFirst({
      where: { txnId: id, isAccepted: null },
    })

    await prisma.$transaction(async (tx) => {
      await tx.bankTransaction.update({
        where: { id },
        data: { matchState: 'searching' },
      })
      if (sugg) {
        await tx.matchSuggestion.update({
          where: { id: sugg.id },
          data: { isAccepted: false },
        })
      }
    })

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
