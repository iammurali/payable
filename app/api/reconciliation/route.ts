import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { effectiveCategory } from '@/lib/payees'
import { Prisma } from '@/app/generated/prisma/client'

const PAGE_SIZE = 50

// Paginated transaction listing for the "All transactions" tab.
export async function GET(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const statement = await prisma.bankStatement.findFirst({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
    })
    if (!statement) return NextResponse.json({ transactions: [], total: 0, page: 1 })

    const { searchParams } = new URL(req.url)
    const direction = searchParams.get('direction')
    const state = searchParams.get('state')
    const q = searchParams.get('q')?.trim()
    const page = Math.max(1, Number(searchParams.get('page') ?? 1))

    const where: Prisma.BankTransactionWhereInput = {
      statementId: statement.id,
      ...(direction ? { direction } : {}),
      ...(state ? { matchState: state as Prisma.BankTransactionWhereInput['matchState'] } : {}),
      ...(q
        ? {
            OR: [
              { description: { contains: q, mode: 'insensitive' } },
              { partyName: { contains: q, mode: 'insensitive' } },
              { partyUpiId: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    }

    const [total, txns] = await Promise.all([
      prisma.bankTransaction.count({ where }),
      prisma.bankTransaction.findMany({
        where,
        include: { payee: true },
        orderBy: [{ txnDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ])

    return NextResponse.json({
      total,
      page,
      pageSize: PAGE_SIZE,
      transactions: txns.map((t) => {
        const cat = effectiveCategory(t)
        return {
          id: t.id,
          date: t.txnDate.toISOString().split('T')[0],
          description: t.description,
          partyName: t.partyName,
          partyUpiId: t.partyUpiId,
          amount: Number(t.amount),
          direction: t.direction,
          matchState: t.matchState,
          category: cat.category,
          categoryConfirmed: cat.confirmed,
          payeeId: t.payeeId,
        }
      }),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
