import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { effectiveCategory } from '@/lib/payees'
import { labelFor } from '@/lib/categories'
import { parseRule, AIUnavailableError, AINotConfiguredError } from '@/lib/gemini'
import { heuristicRule } from '@/lib/rule'
import { auditorBlocked } from '@/lib/auth-guard'

// Turns a natural-language rule ("UPI payments of ₹40 are refunds") into a
// deterministic filter and returns every matching transaction — unlike the AI
// analyse pass, this is exact and uncapped, and applies at the transaction level
// (not the payee), because a pattern targets specific transactions.
export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json().catch(() => ({}))
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
    if (!prompt) return NextResponse.json({ error: 'Describe a rule first' }, { status: 400 })

    // Try the deterministic parser first — instant, free, and reliable for the
    // common structured rules; fall back to the AI only for freer phrasing.
    let rule = heuristicRule(prompt)
    let parsedBy: 'rule' | 'ai' = 'rule'
    if (!rule) {
      parsedBy = 'ai'
      try {
        rule = await parseRule(prompt)
      } catch (e) {
        if (e instanceof AIUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 })
        if (e instanceof AINotConfiguredError) return NextResponse.json({ error: e.message }, { status: 400 })
        throw e
      }
    }
    if (!rule) return NextResponse.json({ error: "Couldn't understand that rule — try rephrasing." }, { status: 422 })

    const toPaise = (r?: number) => (r != null ? BigInt(Math.round(r * 100)) : undefined)
    const amountFilter =
      rule.amountExact != null
        ? { amount: toPaise(rule.amountExact) }
        : rule.amountMin != null || rule.amountMax != null
          ? { amount: { ...(rule.amountMin != null ? { gte: toPaise(rule.amountMin) } : {}), ...(rule.amountMax != null ? { lte: toPaise(rule.amountMax) } : {}) } }
          : {}

    const matched = await prisma.bankTransaction.findMany({
      where: {
        orgId: org.id,
        direction: rule.direction ?? 'debit',
        matchState: { in: ['unmatched', 'searching', 'suggested'] },
        ...(rule.txnType ? { txnType: rule.txnType } : {}),
        ...amountFilter,
        ...(rule.descriptionContains?.length
          ? { AND: rule.descriptionContains.map((k) => ({ description: { contains: k, mode: 'insensitive' as const } })) }
          : {}),
      },
      include: { payee: true },
      orderBy: { amount: 'desc' },
      take: 2000,
    })

    // "already categorised as X" narrows to the current effective category.
    const filtered = rule.currentCategory
      ? matched.filter((t) => effectiveCategory(t).category === rule.currentCategory)
      : matched

    const items = filtered.slice(0, 500).map((t) => ({
      txnId: t.id,
      date: t.txnDate.toISOString().split('T')[0],
      name: t.payee?.name ?? t.partyName ?? t.description.slice(0, 40),
      sample: t.description.replace(/\s+/g, ' ').slice(0, 120),
      amount: Number(t.amount),
      currentCategory: effectiveCategory(t).category,
    }))
    const total = filtered.reduce((s, t) => s + Number(t.amount), 0)

    return NextResponse.json({
      rule: {
        targetCategory: rule.targetCategory,
        targetLabel: labelFor(rule.targetCategory),
        summary: rule.summary,
        direction: rule.direction ?? 'debit',
        txnType: rule.txnType ?? null,
        amountExact: rule.amountExact ?? null,
        amountMin: rule.amountMin ?? null,
        amountMax: rule.amountMax ?? null,
        descriptionContains: rule.descriptionContains ?? [],
        currentCategory: rule.currentCategory ?? null,
      },
      matchCount: filtered.length,
      total,
      items,
      parsedBy,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
