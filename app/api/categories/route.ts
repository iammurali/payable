import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { CATEGORY_LABELS, DEBIT_CATEGORIES, CREDIT_CATEGORIES, labelFor } from '@/lib/categories'

// Category vocabulary for pickers: curated built-ins (direction-scoped) plus
// any custom categories this org has already used on payees or transactions.
export async function GET(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const { searchParams } = new URL(req.url)
    const direction = searchParams.get('direction')
    const builtins =
      direction === 'debit' ? DEBIT_CATEGORIES : direction === 'credit' ? CREDIT_CATEGORIES : Object.keys(CATEGORY_LABELS)

    const [payeeCats, txnCats] = await Promise.all([
      prisma.payee.findMany({
        where: { orgId: org.id, category: { not: null } },
        select: { category: true },
        distinct: ['category'],
      }),
      prisma.bankTransaction.findMany({
        where: { orgId: org.id, category: { not: null } },
        select: { category: true },
        distinct: ['category'],
      }),
    ])

    const customs = [...new Set([...payeeCats, ...txnCats].map((r) => r.category!))]
      .filter((c) => !(c in CATEGORY_LABELS))
      .sort()

    return NextResponse.json({
      categories: [
        ...builtins.map((key) => ({ key, label: labelFor(key), builtin: true })),
        ...customs.map((key) => ({ key, label: labelFor(key), builtin: false })),
      ],
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
