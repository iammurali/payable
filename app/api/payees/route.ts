import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'

// Payee directory with debit stats, for the "Payees and rules" tab.
// Sorted by total debit amount; search by name/UPI id.
export async function GET(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const { searchParams } = new URL(req.url)
    const q = searchParams.get('q')?.trim()
    const limit = Math.min(200, Number(searchParams.get('limit') ?? 100))

    const payees = await prisma.payee.findMany({
      where: {
        orgId: org.id,
        transactions: { some: { direction: 'debit' } },
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { upiId: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { vendor: { select: { id: true, name: true } } },
    })

    const stats = await prisma.bankTransaction.groupBy({
      by: ['payeeId'],
      where: { orgId: org.id, direction: 'debit', payeeId: { in: payees.map((p) => p.id) } },
      _count: { _all: true },
      _sum: { amount: true },
      _max: { txnDate: true },
    })
    const statMap = new Map(stats.map((s) => [s.payeeId, s]))

    const rows = payees
      .map((p) => {
        const s = statMap.get(p.id)
        return {
          id: p.id,
          name: p.name,
          upiId: p.upiId,
          category: p.category,
          categoryConfirmed: p.categoryConfirmed,
          vendorId: p.vendorId,
          vendorName: p.vendor?.name ?? null,
          txnCount: s?._count._all ?? 0,
          total: Number(s?._sum.amount ?? 0),
          lastDate: s?._max.txnDate?.toISOString().split('T')[0] ?? null,
        }
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, limit)

    return NextResponse.json({ payees: rows })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
