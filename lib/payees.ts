import type { ParsedDescription } from './parseDescription'

// A payee is the durable identity of a bank counterparty. The key is the UPI ID
// when present (stable across statements), else the normalized narration name.
export function payeeKey(parsed: ParsedDescription): string | null {
  if (parsed.partyUpiId) return parsed.partyUpiId
  if (parsed.partyName) return parsed.partyName.trim().toUpperCase()
  return null
}

// Effective category for a transaction:
// per-txn user override > user-confirmed payee rule > keyword suggestion.
export function effectiveCategory(txn: {
  category: string | null
  autoCategory: string | null
  payee?: { category: string | null; categoryConfirmed: boolean } | null
}): { category: string | null; confirmed: boolean } {
  if (txn.category) return { category: txn.category, confirmed: true }
  if (txn.payee?.categoryConfirmed && txn.payee.category) {
    return { category: txn.payee.category, confirmed: true }
  }
  return { category: txn.autoCategory ?? txn.payee?.category ?? null, confirmed: false }
}

// A debit is resolved when a human decision covers it: a confirmed invoice/payment
// match, a confirmed non-AP category (direct or via payee rule), or legacy ignored
// state. A confirmed "vendor_payment" is NOT resolution — vendor payments belong in
// the ledger, so they stay open until matched to an invoice or recorded payment.
// Credits are informational and auto-resolve.
export function isResolved(txn: {
  direction: string
  matchState: string
  category: string | null
  autoCategory: string | null
  payee?: { category: string | null; categoryConfirmed: boolean } | null
}): boolean {
  if (txn.direction === 'credit') return true
  if (txn.matchState === 'confirmed' || txn.matchState === 'ignored') return true
  const cat = effectiveCategory(txn)
  return cat.confirmed && cat.category !== 'vendor_payment'
}
