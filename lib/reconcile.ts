import { computeStatus } from '@/lib/invoice-status'
import { InvoiceStatus, Prisma } from '@/app/generated/prisma/client'

type Tx = Prisma.TransactionClient

type SuggestionWithRelations = {
  id: string
  txnId: string
  invoiceId: string | null
  paymentId: string | null
  transaction: { id: string; amount: bigint; txnDate: Date }
  invoice: {
    id: string
    vendorId: string
    number: string
    total: bigint
    amountPaid: bigint
    dueDate: Date | null
  } | null
  payment: { id: string; txnId: string | null; invoiceId: string | null } | null
}

// Accept a match suggestion. Invariant: a rupee leaving the bank appears in the
// ledger exactly once — if a recorded payment already covers this line, link it;
// only otherwise create a payment (which is when invoice totals move).
export async function acceptSuggestion(
  tx: Tx,
  orgId: string,
  userId: string | null,
  sugg: SuggestionWithRelations
): Promise<void> {
  const txn = sugg.transaction
  const dateStr = txn.txnDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  if (sugg.paymentId && sugg.payment) {
    // Recorded-payment link: totals were applied when the payment was recorded.
    if (sugg.payment.txnId === null) {
      await tx.payment.update({ where: { id: sugg.paymentId }, data: { txnId: txn.id } })
    }
    await tx.auditEvent.create({
      data: {
        orgId,
        actorId: userId,
        kind: 'paid',
        entityType: 'payment',
        entityId: sugg.paymentId,
        message: `Bank transaction of ${dateStr} linked to recorded payment`,
      },
    })
  } else if (sugg.invoiceId && sugg.invoice) {
    const inv = sugg.invoice

    // Dedup: an unlinked recorded payment for the same invoice and amount is
    // this money already in the ledger — link it instead of double-counting.
    const existing = await tx.payment.findFirst({
      where: { orgId, invoiceId: inv.id, txnId: null, amount: txn.amount },
    })
    if (existing) {
      await tx.payment.update({ where: { id: existing.id }, data: { txnId: txn.id } })
    } else {
      await tx.payment.create({
        data: {
          orgId,
          vendorId: inv.vendorId,
          invoiceId: inv.id,
          txnId: txn.id,
          amount: txn.amount,
          paidOn: txn.txnDate,
          recordedBy: userId,
        },
      })
      const newAmountPaid = inv.amountPaid + txn.amount
      const newStatus = computeStatus({
        amountPaid: Number(newAmountPaid),
        total: Number(inv.total),
        dueDate: inv.dueDate,
        confirmed: true,
      })
      await tx.invoice.update({
        where: { id: inv.id },
        data: {
          amountPaid: newAmountPaid,
          status: newStatus as InvoiceStatus,
          paidVia: `Statement · ${dateStr}`,
        },
      })
    }
    await tx.auditEvent.create({
      data: {
        orgId,
        actorId: userId,
        kind: 'paid',
        entityType: 'invoice',
        entityId: inv.id,
        message: `Payment for invoice ${inv.number} matched to bank statement (${dateStr})`,
      },
    })
  } else {
    throw new Error('Suggestion has neither invoice nor payment')
  }

  await tx.bankTransaction.update({ where: { id: txn.id }, data: { matchState: 'confirmed' } })
  await tx.matchSuggestion.update({ where: { id: sugg.id }, data: { isAccepted: true } })
}

export const suggestionInclude = {
  transaction: true,
  invoice: true,
  payment: true,
} as const
