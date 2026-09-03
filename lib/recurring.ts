import { prisma } from './db'

export interface RecurringCandidate {
  payeeId: string
  name: string
  count: number
  medianAmount: number
  suggestedCategory: string
  sampleDescription: string
  firstDate: string
  lastDate: string
}

const MIN_OCCURRENCES = 3
const MIN_SPAN_DAYS = 50
const AMOUNT_TOLERANCE = 0.15

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function mode(values: string[]): string {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best = values[0]
  let bestCount = 0
  for (const [v, c] of counts) {
    if (c > bestCount) {
      best = v
      bestCount = c
    }
  }
  return best
}

// Finds payees with an unconfirmed category whose debit transactions recur on
// a roughly regular cadence with a roughly consistent amount — the "this looks
// like your monthly rent" pattern — so the user can confirm a standing rule in
// one click instead of re-categorising every statement.
export async function detectRecurringPayees(orgId: string): Promise<RecurringCandidate[]> {
  const txns = await prisma.bankTransaction.findMany({
    where: {
      orgId,
      direction: 'debit',
      payeeId: { not: null },
      payee: { categoryConfirmed: false },
    },
    select: {
      payeeId: true,
      amount: true,
      txnDate: true,
      description: true,
      autoCategory: true,
      payee: { select: { name: true } },
    },
    orderBy: { txnDate: 'asc' },
  })

  const byPayee = new Map<string, typeof txns>()
  for (const t of txns) {
    if (!t.payeeId) continue
    const list = byPayee.get(t.payeeId) ?? []
    list.push(t)
    byPayee.set(t.payeeId, list)
  }

  const candidates: RecurringCandidate[] = []
  for (const [payeeId, group] of byPayee) {
    if (group.length < MIN_OCCURRENCES) continue

    const first = group[0].txnDate
    const last = group[group.length - 1].txnDate
    const spanDays = (last.getTime() - first.getTime()) / (1000 * 60 * 60 * 24)
    if (spanDays < MIN_SPAN_DAYS) continue

    const amounts = group.map((t) => Number(t.amount))
    const med = median(amounts)
    if (med <= 0) continue
    const withinTolerance = amounts.filter((a) => Math.abs(a - med) / med <= AMOUNT_TOLERANCE).length
    if (withinTolerance / amounts.length < 0.8) continue

    candidates.push({
      payeeId,
      name: group[0].payee?.name ?? 'Unknown payee',
      count: group.length,
      medianAmount: med,
      suggestedCategory: mode(group.map((t) => t.autoCategory ?? 'other')),
      sampleDescription: group[group.length - 1].description,
      firstDate: first.toISOString().split('T')[0],
      lastDate: last.toISOString().split('T')[0],
    })
  }

  return candidates.sort((a, b) => b.medianAmount * b.count - a.medianAmount * a.count).slice(0, 20)
}
