export type MatchResult = {
  invoiceId: string
  confidence: 'high' | 'medium' | 'low'
  reason: string
} | null

type OpenInvoice = {
  id: string
  total: number
  amountPaid: number
  vendorName: string
  number: string
}

function normalize(text: string): string[] {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2)
}

function tokenOverlap(a: string[], b: string[]): number {
  const setB = new Set(b)
  return a.filter((t) => setB.has(t)).length
}

export function findMatch(
  description: string,
  amount: number,
  openInvoices: OpenInvoice[]
): MatchResult {
  const narrationTokens = normalize(description)
  let best: MatchResult = null
  let bestScore = 0

  for (const inv of openInvoices) {
    const remaining = inv.total - inv.amountPaid
    const vendorTokens = normalize(inv.vendorName)
    const overlap = tokenOverlap(narrationTokens, vendorTokens)
    const hasInvoiceNumber = description.toUpperCase().includes(inv.number.toUpperCase())
    const exactAmount = amount === inv.total
    const partialAmount = amount < inv.total && amount > 0

    let confidence: 'high' | 'medium' | 'low' | null = null
    let reason = ''
    let score = 0

    if (overlap >= 1 && (exactAmount || (hasInvoiceNumber && partialAmount))) {
      confidence = 'high'
      reason = 'Name & amount matched'
      score = 100 + overlap
    } else if (exactAmount && amount === remaining) {
      confidence = 'high'
      reason = 'Name & amount matched'
      score = 90
    } else if (hasInvoiceNumber && exactAmount) {
      confidence = 'high'
      reason = 'Invoice number & amount matched'
      score = 95
    } else if (exactAmount && overlap === 0) {
      confidence = 'medium'
      reason = 'Amount matched · name unclear'
      score = 60
    } else if (overlap >= 1 && partialAmount) {
      confidence = 'medium'
      reason = 'Partial amount · name matched'
      score = 50 + overlap
    } else if (hasInvoiceNumber) {
      confidence = 'low'
      reason = 'Invoice number found in narration'
      score = 30
    } else if (overlap >= 2) {
      confidence = 'low'
      reason = 'Vendor name partially matched'
      score = 20
    }

    if (confidence && score > bestScore) {
      bestScore = score
      best = { invoiceId: inv.id, confidence, reason }
    }
  }

  return best
}
