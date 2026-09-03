import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { effectiveCategory, isResolved } from '@/lib/payees'
import { labelFor } from '@/lib/categories'
import { categorizeTransactions, type TxnRow } from '@/lib/gemini'
import { getGeminiApiKey } from '@/lib/settings'
import { auditorBlocked } from '@/lib/auth-guard'

// Analyses every still-pending debit and proposes a category for each, grouped
// into buckets the user can confirm in one click (e.g. "all refunds"). Uses AI
// when a key is configured, otherwise falls back to the keyword suggestions.
const MAX_ANALYSE = 240

type Item = {
  payeeId: string | null
  txnIds: string[]
  name: string
  sample: string
  txnCount: number
  total: number
  confidence: 'high' | 'medium' | 'low'
  reason: string
  keywordHint: string | null
}

export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const rawBody = await req.json().catch(() => ({}))
    const guidance = typeof rawBody?.guidance === 'string' ? rawBody.guidance : undefined
    // 'keyword' = instant grouping by current suggestion (no AI, no cap);
    // 'ai' = read each narration with the model to sharpen the guesses.
    const mode: 'keyword' | 'ai' = rawBody?.mode === 'ai' ? 'ai' : 'keyword'

    const statement = await prisma.bankStatement.findFirst({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
    })
    if (!statement) return NextResponse.json({ buckets: [], analysed: 0, source: 'none' })

    const debits = await prisma.bankTransaction.findMany({
      where: {
        statementId: statement.id,
        direction: 'debit',
        matchState: { in: ['unmatched', 'searching', 'suggested'] },
      },
      include: { payee: true },
      orderBy: { txnDate: 'desc' },
    })

    // Group pending, unresolved debits by payee (payee-less txns group alone).
    const groups = new Map<string, Item>()
    for (const txn of debits) {
      if (isResolved(txn)) continue
      const key = txn.payeeId ?? `__txn_${txn.id}`
      const cat = effectiveCategory(txn)
      const existing = groups.get(key)
      if (existing) {
        existing.txnIds.push(txn.id)
        existing.txnCount++
        existing.total += Number(txn.amount)
      } else {
        groups.set(key, {
          payeeId: txn.payeeId,
          txnIds: [txn.id],
          name: txn.payee?.name ?? txn.partyName ?? txn.description.slice(0, 48),
          sample: txn.description,
          txnCount: 1,
          total: Number(txn.amount),
          confidence: 'low',
          reason: '',
          keywordHint: cat.category,
        })
      }
    }

    const allItems = Array.from(groups.values()).sort((a, b) => b.total - a.total)
    // Instant grouping keeps every pending payee; the AI pass is capped for cost.
    const items = mode === 'ai' ? allItems.slice(0, MAX_ANALYSE) : allItems

    // Ask the model to categorise each group; map verdicts back by index.
    let source: 'ai' | 'keyword' = 'keyword'
    if (mode === 'ai' && getGeminiApiKey() && items.length > 0) {
      const rows: TxnRow[] = items.map((it, i) => ({
        ref: i,
        name: it.name,
        amount: it.total,
        hint: it.keywordHint,
        sample: it.sample,
      }))
      try {
        const verdicts = await categorizeTransactions(rows, guidance)
        if (verdicts.length > 0) {
          source = 'ai'
          const byRef = new Map(verdicts.map((v) => [v.ref, v]))
          items.forEach((it, i) => {
            const v = byRef.get(i)
            if (v) {
              it.keywordHint = v.category
              it.confidence = v.confidence
              it.reason = v.reason
            }
          })
        }
      } catch (e) {
        console.error('AI analyse failed, using keyword fallback:', e)
      }
    }

    // Anything the model didn't rule on (or keyword-only mode) falls back to the
    // keyword guess so no pending item is silently dropped from the buckets.
    for (const it of items) {
      if (!it.reason) it.reason = source === 'ai' ? 'kept keyword guess' : 'keyword match'
      if (!it.keywordHint) it.keywordHint = 'other'
    }

    // Roll the per-payee items up into category buckets.
    const bucketMap = new Map<string, { category: string; items: Item[] }>()
    for (const it of items) {
      const cat = it.keywordHint ?? 'other'
      const b = bucketMap.get(cat) ?? { category: cat, items: [] }
      b.items.push(it)
      bucketMap.set(cat, b)
    }

    const rank = { high: 0, medium: 1, low: 2 } as const
    const buckets = Array.from(bucketMap.values())
      .map((b) => {
        const total = b.items.reduce((s, it) => s + it.total, 0)
        const txnCount = b.items.reduce((s, it) => s + it.txnCount, 0)
        // Bucket confidence = its weakest item, so a mixed bucket reads honestly.
        const confidence = b.items.reduce<'high' | 'medium' | 'low'>(
          (worst, it) => (rank[it.confidence] > rank[worst] ? it.confidence : worst),
          'high'
        )
        return {
          category: b.category,
          label: labelFor(b.category),
          payeeCount: b.items.length,
          txnCount,
          total,
          confidence,
          items: b.items
            .sort((a, b2) => b2.total - a.total)
            .map((it) => ({
              payeeId: it.payeeId,
              txnIds: it.txnIds,
              name: it.name,
              sample: it.sample.replace(/\s+/g, ' ').slice(0, 120),
              txnCount: it.txnCount,
              total: it.total,
              confidence: it.confidence,
              reason: it.reason,
            })),
        }
      })
      .sort((a, b) => b.total - a.total)

    return NextResponse.json({
      buckets,
      analysed: items.length,
      skipped: allItems.length - items.length,
      source,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
