// Shared category vocabulary — safe to import from client components.

export const CATEGORY_LABELS: Record<string, string> = {
  vendor_payment: 'Vendor payment',
  salary: 'Salary',
  advertising: 'Advertising',
  shipping: 'Shipping',
  gateway_fee: 'Gateway fee',
  bank_charges: 'Bank charges',
  tax_payment: 'Tax payment',
  refund: 'Refund',
  internal_transfer: 'Internal transfer',
  customer_receipt: 'Customer receipt',
  aggregator_receipt: 'Aggregator receipt',
  other: 'Other',
}

export const DEBIT_CATEGORIES = [
  'vendor_payment',
  'salary',
  'advertising',
  'shipping',
  'gateway_fee',
  'bank_charges',
  'tax_payment',
  'refund',
  'internal_transfer',
  'other',
]

export const CREDIT_CATEGORIES = ['customer_receipt', 'aggregator_receipt', 'refund', 'other']

export const CATEGORY_COLORS: Record<string, { color: string; bg: string }> = {
  vendor_payment: { color: '#2a5fd0', bg: '#eef2fd' },
  salary: { color: '#7c3aed', bg: '#f3f0ff' },
  advertising: { color: '#b45309', bg: '#fef3c7' },
  shipping: { color: '#0369a1', bg: '#e0f2fe' },
  gateway_fee: { color: '#9a3412', bg: '#fff7ed' },
  bank_charges: { color: '#6b7280', bg: '#f3f4f6' },
  tax_payment: { color: '#1e7148', bg: '#d1fae5' },
  refund: { color: '#c026d3', bg: '#fdf4ff' },
  internal_transfer: { color: '#6b7280', bg: '#f3f4f6' },
  customer_receipt: { color: '#2a7a48', bg: '#e9f6ee' },
  aggregator_receipt: { color: '#2a5fd0', bg: '#eef2fd' },
  other: { color: '#6b7280', bg: '#f3f4f6' },
}

export function isValidCategory(value: string): boolean {
  return value in CATEGORY_LABELS
}
