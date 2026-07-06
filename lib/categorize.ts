import type { ParsedDescription } from './parseDescription'

const ADVERTISING = ['META ADS', 'FACEBOOK', 'GOOGLE ADS']
const SHIPPING = ['SHIPROCKET', 'BIGFOOT RETAIL']
const GATEWAY = ['RAZORPAY']
const AGGREGATORS = ['EASEBUZZ', 'RAZORPAY', 'GOOGLE IND', 'PAYU', 'CASHFREE']
// Marketplaces and couriers that remit sales/COD collections as credits.
const MARKETPLACES = ['SHIPROCKET', 'FLIPKART', 'MEESHO', 'ST COURIER', 'AMAZON', 'DELHIVERY']
const SALARY_WORDS = ['SALARY', 'SALARIES', 'SAL ']

export type AutoCategory =
  | 'customer_receipt'
  | 'aggregator_receipt'
  | 'marketplace_remittance'
  | 'vendor_payment'
  | 'salary'
  | 'internal_transfer'
  | 'advertising'
  | 'shipping'
  | 'gateway_fee'
  | 'bank_charges'
  | 'tax_payment'
  | 'refund'
  | 'other'

export function autoCategory(
  direction: 'debit' | 'credit',
  parsed: ParsedDescription,
  rawDesc: string
): AutoCategory {
  const desc = rawDesc.toUpperCase()
  const name = (parsed.partyName ?? '').toUpperCase()
  const ref = (parsed.refText ?? '').toUpperCase()

  if (direction === 'credit') {
    if (MARKETPLACES.some((kw) => name.includes(kw) || desc.includes(kw))) return 'marketplace_remittance'
    if (parsed.txnType === 'neft') {
      if (AGGREGATORS.some((kw) => name.includes(kw) || desc.includes(kw))) return 'aggregator_receipt'
    }
    return 'customer_receipt'
  }

  // Debits
  if (parsed.txnType === 'inet') {
    if (SALARY_WORDS.some((kw) => ref.includes(kw) || desc.includes(kw))) return 'salary'
    return 'internal_transfer'
  }
  if (SALARY_WORDS.some((kw) => desc.includes(kw) || ref.includes(kw))) return 'salary'
  if (ADVERTISING.some((kw) => name.includes(kw) || desc.includes(kw))) return 'advertising'
  if (SHIPPING.some((kw) => name.includes(kw) || desc.includes(kw))) return 'shipping'
  if (GATEWAY.some((kw) => name.includes(kw) || desc.includes(kw))) return 'gateway_fee'
  // Bank-originated charges — check before vendor_payment fallback.
  // Use negative lookahead equivalent: RECHARGE is not a charge (e.g. "ShiprocketRecharge").
  // "Txn Amt.X Charges.Y" narrations are transfers that MENTION a fee, not fee lines.
  const isBankCharge =
    (desc.includes('CHARGES') && !desc.includes('RECHARGE') && !desc.includes('TXN AMT')) ||
    desc.includes('CHRGS') ||
    desc.includes('SERVICE CHARGE') ||
    desc.includes('ANNUAL FEE') ||
    desc.includes('SMS FEE') ||
    desc.includes('PROCESSING FEE') ||
    desc.includes('BANK CHARGES') ||
    desc.includes('NEFT CHRG') ||
    desc.includes('IMPS CHRG') ||
    desc.includes('RTGS CHRG')
  if (isBankCharge) return 'bank_charges'
  if (desc.includes('GST PAYMENT') || desc.includes('TAX PAYMENT') || desc.includes('TIN PAYMENT') || desc.includes('TDS')) return 'tax_payment'
  if (ref.includes('REFUND') || desc.includes('REFUND')) return 'refund'
  if (parsed.txnType === 'upi' || parsed.txnType === 'neft' || parsed.txnType === 'imps') return 'vendor_payment'
  return 'other'
}
