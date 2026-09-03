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
  owner_withdrawal: 'Profit withdrawal',
  customer_receipt: 'Customer receipt',
  aggregator_receipt: 'Aggregator receipt',
  marketplace_remittance: 'Marketplace remittance',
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
  'owner_withdrawal',
  'other',
]

export const CREDIT_CATEGORIES = ['customer_receipt', 'aggregator_receipt', 'marketplace_remittance', 'refund', 'other']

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
  owner_withdrawal: { color: '#6b4bc4', bg: '#f1edfc' },
  customer_receipt: { color: '#2a7a48', bg: '#e9f6ee' },
  aggregator_receipt: { color: '#2a5fd0', bg: '#eef2fd' },
  marketplace_remittance: { color: '#0f766e', bg: '#ccfbf1' },
  other: { color: '#6b7280', bg: '#f3f4f6' },
}

// Users can create their own categories (e.g. "packaging", "rent"). A custom
// category is any lowercase snake_case slug; built-ins get curated labels/colors,
// customs get derived ones.
const CUSTOM_KEY_RE = /^[a-z0-9][a-z0-9_]{0,39}$/

export function isValidCategory(value: string): boolean {
  return value in CATEGORY_LABELS || CUSTOM_KEY_RE.test(value)
}

export function slugifyCategory(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
}

export function labelFor(key: string): string {
  if (key in CATEGORY_LABELS) return CATEGORY_LABELS[key]
  const pretty = key.replace(/_/g, ' ')
  return pretty.charAt(0).toUpperCase() + pretty.slice(1)
}

export function colorFor(key: string): { color: string; bg: string } {
  return CATEGORY_COLORS[key] ?? { color: '#6b7280', bg: '#f3f4f6' }
}
