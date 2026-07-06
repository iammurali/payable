import type { TxnRule } from './gemini'
import { CATEGORY_LABELS, slugifyCategory } from './categories'

// Category words → keys, longest/most-specific first so "bank charges" wins over
// a bare "charges" and "gateway fee" isn't shadowed.
const CATEGORY_WORDS: [RegExp, string][] = [
  [/\bgateway\s+fees?\b/i, 'gateway_fee'],
  [/\bbank\s+(charges?|fees?)\b/i, 'bank_charges'],
  [/\binternal\s+transfers?\b/i, 'internal_transfer'],
  [/\bvendor\s+payments?\b|\bsupplier\s+payments?\b/i, 'vendor_payment'],
  [/\bmarketplace\b|\bremittances?\b/i, 'marketplace_remittance'],
  [/\bcustomer\s+(receipts?|payments?)\b/i, 'customer_receipt'],
  [/\brefunds?\b/i, 'refund'],
  [/\bsalar(?:y|ies)\b|\bwages?\b/i, 'salary'],
  [/\b(?:advertising|adverts?|\bads?\b|marketing)\b/i, 'advertising'],
  [/\b(?:shipping|couriers?|logistics|delivery)\b/i, 'shipping'],
  [/\b(?:gst|tds|tin|tax)\b/i, 'tax_payment'],
]

function findCategories(text: string): { key: string; index: number }[] {
  const hits: { key: string; index: number }[] = []
  const claimed: [number, number][] = []
  for (const [re, key] of CATEGORY_WORDS) {
    const m = re.exec(text)
    if (m && !claimed.some(([s, e]) => m.index < e && m.index + m[0].length > s)) {
      hits.push({ key, index: m.index })
      claimed.push([m.index, m.index + m[0].length])
    }
  }
  return hits.sort((a, b) => a.index - b.index)
}

// Deterministic parse of the common structured rule shapes — so simple rules
// ("UPI payments of ₹40 are refunds") work instantly and without the AI, which
// on the free tier is rate-limited. Returns null when it isn't confident, and
// the caller falls back to the AI parser.
export function heuristicRule(prompt: string): TxnRule | null {
  const text = prompt.trim()
  const lower = text.toLowerCase()

  const cats = findCategories(text)
  if (cats.length === 0) return null

  // "already marked/categorised/tagged as X" → current category; the target is
  // the other category mentioned (or, if only one, the same word after "mark as").
  const alreadyMatch = /\b(?:already|currently|previously)\b[^.]*?\b(?:marked|categoris(?:ed|ed)|tagged|listed|shown)\s+as\b/i.exec(lower)
  let currentCategory: string | undefined
  let target: string | undefined
  if (alreadyMatch && cats.length >= 2) {
    // whichever category sits closest after the "already…as" phrase is current
    const anchor = alreadyMatch.index + alreadyMatch[0].length
    const currentHit = cats.reduce((best, c) => (c.index >= anchor && (!best || c.index < best.index) ? c : best), undefined as (typeof cats)[0] | undefined)
    currentCategory = currentHit?.key
    target = cats.find((c) => c.key !== currentCategory)?.key ?? cats[cats.length - 1].key
  } else {
    // Target is the category after "as"/"to"/"into"/"mark", else the last one.
    const asMatch = /\b(?:mark(?:ed)?(?:\s+them)?\s+as|categoris\w+\s+as|\bas\b|\binto\b|\bare\b)\s+([a-z ]+)/i.exec(text)
    if (asMatch) {
      const tail = findCategories(asMatch[1])
      target = tail[0]?.key
    }
    target = target ?? cats[cats.length - 1].key
  }
  if (!target) return null

  // Amount: "₹40", "40rs", "40 rupees", "amount of 40", "rs 40".
  let amountExact: number | undefined
  let amountMin: number | undefined
  let amountMax: number | undefined
  const between = /\bbetween\s+(?:₹|rs\.?\s*)?([\d,]+)\s*(?:and|to|-)\s*(?:₹|rs\.?\s*)?([\d,]+)/i.exec(lower)
  const over = /\b(?:over|above|more than|greater than|>=?)\s*(?:₹|rs\.?\s*)?([\d,]+)/i.exec(lower)
  const under = /\b(?:under|below|less than|<=?)\s*(?:₹|rs\.?\s*)?([\d,]+)/i.exec(lower)
  const exact = /(?:₹\s*|rs\.?\s*|amount of\s+|amount\s+)([\d,]+)|\b([\d,]+)\s*(?:rs\b|rupees?|₹)/i.exec(lower)
  const toNum = (s: string) => Number(s.replace(/,/g, ''))
  if (between) { amountMin = toNum(between[1]); amountMax = toNum(between[2]) }
  else if (over) amountMin = toNum(over[1])
  else if (under) amountMax = toNum(under[1])
  else if (exact) amountExact = toNum(exact[1] ?? exact[2])

  const txnType = /\bupi\b/i.test(lower) ? 'upi' : /\bneft\b/i.test(lower) ? 'neft' : /\bimps\b/i.test(lower) ? 'imps' : /\binet\b/i.test(lower) ? 'inet' : undefined
  const direction = /\b(received|credited?|incoming|inflow|money in)\b/i.test(lower) ? 'credit' : /\b(sent|paid|debited?|outgoing|outflow|money out)\b/i.test(lower) ? 'debit' : undefined

  // Require at least one concrete condition, else this is too broad to trust
  // deterministically — let the AI handle it.
  const hasCondition = amountExact != null || amountMin != null || amountMax != null || !!txnType || !!currentCategory
  if (!hasCondition) return null

  const targetKey = target in CATEGORY_LABELS ? target : slugifyCategory(target)
  const label = CATEGORY_LABELS[targetKey] ?? targetKey.replace(/_/g, ' ')

  const bits: string[] = []
  if (direction === 'credit') bits.push('money received')
  else bits.push('payments')
  if (txnType) bits.push(`via ${txnType.toUpperCase()}`)
  if (amountExact != null) bits.push(`of exactly ₹${amountExact}`)
  else if (amountMin != null && amountMax != null) bits.push(`between ₹${amountMin} and ₹${amountMax}`)
  else if (amountMin != null) bits.push(`over ₹${amountMin}`)
  else if (amountMax != null) bits.push(`under ₹${amountMax}`)
  if (currentCategory) bits.push(`currently ${CATEGORY_LABELS[currentCategory] ?? currentCategory}`)

  return {
    targetCategory: targetKey,
    direction,
    txnType,
    amountExact,
    amountMin,
    amountMax,
    currentCategory,
    summary: `Mark ${bits.join(' ')} as ${label}`,
  }
}
