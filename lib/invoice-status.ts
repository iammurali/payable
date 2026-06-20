export type InvoiceStatus = 'pending_review' | 'unpaid' | 'partially_paid' | 'overdue' | 'paid'

export function computeStatus(opts: {
  amountPaid: number
  total: number
  dueDate: Date | null
  confirmed: boolean
  today?: Date
}): InvoiceStatus {
  const today = opts.today ?? new Date()
  if (!opts.confirmed) return 'pending_review'
  if (opts.amountPaid >= opts.total) return 'paid'
  let status: InvoiceStatus = opts.amountPaid > 0 ? 'partially_paid' : 'unpaid'
  if (['unpaid', 'partially_paid'].includes(status) && opts.dueDate && opts.dueDate < today) {
    return 'overdue'
  }
  return status
}
