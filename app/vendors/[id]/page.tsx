export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { Chip } from '@/components/ui/Chip'
import { InvoiceStatus } from '@/app/generated/prisma/client'
import { RecordPaymentForm } from '@/components/vendor/RecordPaymentForm'
import { AllocateControl } from '@/components/vendor/AllocateControl'
import { GstinEditor } from '@/components/vendor/GstinEditor'

type LedgerEntry = {
  id: string
  date: Date
  kind: 'invoice' | 'payment'
  label: string
  invoiceId: string | null
  invoiceNumber: string | null
  billed: number
  paid: number
  balance: number
  bankLinked: boolean
  bankDate: Date | null
  unallocatedPaymentId: string | null
}

const mono = "'IBM Plex Mono', monospace"

const txnStateStyle: Record<string, { bg: string; color: string; label: string }> = {
  confirmed: { bg: 'var(--success-bg)', color: 'var(--success-text)', label: 'Confirmed' },
  suggested: { bg: 'var(--ext-review-bg)', color: 'var(--ext-review-color)', label: 'Suggested' },
  searching: { bg: 'var(--warning-bg)', color: 'var(--warning-text)', label: 'Searching' },
  unmatched: { bg: 'var(--chip-unpaid-bg)', color: 'var(--chip-unpaid-color)', label: 'Unmatched' },
  ignored: { bg: 'var(--chip-unpaid-bg)', color: 'var(--text-muted2)', label: 'Ignored' },
}

function MonthlyChart({ months }: { months: { key: string; label: string; year: string; amount: number }[] }) {
  if (months.length === 0) return null
  const maxAmount = Math.max(...months.map((m) => m.amount))
  const compact = (paise: number) => {
    const rs = paise / 100
    if (rs >= 100000) return '₹' + (rs / 100000).toFixed(1).replace(/\.0$/, '') + 'L'
    if (rs >= 1000) return '₹' + (rs / 1000).toFixed(1).replace(/\.0$/, '') + 'K'
    return '₹' + Math.round(rs)
  }
  return (
    <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
      {months.map((m) => {
        const barH = maxAmount > 0 ? Math.max(4, Math.round((m.amount / maxAmount) * 84)) : 4
        const isMax = m.amount === maxAmount && m.amount > 0
        return (
          <div key={m.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 auto', width: 52 }}>
            <div style={{ height: 16, display: 'flex', alignItems: 'center' }}>
              <span style={{ fontSize: 9.5, fontWeight: isMax ? 700 : 400, color: isMax ? 'var(--brand)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {m.amount > 0 ? compact(m.amount) : ''}
              </span>
            </div>
            <div style={{ height: 84, display: 'flex', alignItems: 'flex-end' }}>
              <div style={{
                width: 30, height: barH, borderRadius: '4px 4px 0 0',
                background: m.amount === 0 ? 'var(--border)' : isMax ? 'var(--brand)' : 'color-mix(in srgb, var(--brand) 50%, transparent)',
              }} />
            </div>
            <div style={{ paddingTop: 5, textAlign: 'center' }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-mid)' }}>{m.label}</div>
              <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{m.year}</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default async function VendorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const vendor = await prisma.vendor.findUnique({
    where: { id },
    include: {
      bankAccounts: { where: { active: true } },
      invoices: { orderBy: { createdAt: 'desc' } },
    },
  })
  if (!vendor) notFound()

  const [payments, linkedPayees] = await Promise.all([
    prisma.payment.findMany({
      where: { vendorId: id },
      include: { invoice: { select: { id: true, number: true } }, txn: { select: { txnDate: true } } },
      orderBy: { paidOn: 'asc' },
    }),
    prisma.payee.findMany({ where: { vendorId: id } }),
  ])

  // All bank debits reaching this vendor through its linked payee(s) — the full
  // picture of money that moved, independent of whether it's been turned into a
  // formal Payment record yet. Confirmed/ignored ones are already reflected as
  // Payments in the ledger below; the rest are what the ledger alone would miss.
  const payeeTxns = linkedPayees.length
    ? await prisma.bankTransaction.findMany({
        where: {
          payeeId: { in: linkedPayees.map((p) => p.id) },
          direction: 'debit',
        },
        orderBy: { txnDate: 'desc' },
      })
    : []
  const unconfirmedTxns = payeeTxns.filter((t) => t.matchState !== 'confirmed' && t.matchState !== 'ignored')

  // Rollups (pending-review invoices are not liabilities yet)
  const realInvoices = vendor.invoices.filter((inv) => inv.status !== 'pending_review')
  const billed = realInvoices.reduce((s, inv) => s + Number(inv.total), 0)
  const paidTotal = payments.reduce((s, p) => s + Number(p.amount), 0)
  const balanceDue = billed - paidTotal
  // Credit balance: payments never allocated to an invoice, plus the excess on
  // invoices paid for more than their total — both are money owed back to us,
  // and previously only the first half showed up anywhere on this page.
  const unallocated = payments.filter((p) => !p.invoiceId).reduce((s, p) => s + Number(p.amount), 0)
  const overpaidOnInvoices = realInvoices.reduce((s, inv) => s + Math.max(0, Number(inv.amountPaid) - Number(inv.total)), 0)
  const creditBalance = unallocated + overpaidOnInvoices
  const overdueAmount = vendor.invoices
    .filter((inv) => inv.status === 'overdue')
    .reduce((s, inv) => s + Number(inv.total - inv.amountPaid), 0)
  // Categorized bank spend to this vendor that has no invoice behind it yet —
  // real money paid out that the Billed/Paid/Balance cards above (invoice-only)
  // don't reflect, so it needs its own line rather than looking like ₹0 activity.
  const uninvoicedSpend = unconfirmedTxns.reduce((s, t) => s + Number(t.amount), 0)

  // Ledger: invoices post as debits, payments as credits, running balance
  const entries: LedgerEntry[] = [
    ...realInvoices.map((inv) => ({
      id: 'inv_' + inv.id,
      date: inv.issueDate,
      kind: 'invoice' as const,
      label: 'Invoice',
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      billed: Number(inv.total),
      paid: 0,
      balance: 0,
      bankLinked: false,
      bankDate: null,
      unallocatedPaymentId: null,
    })),
    ...payments.map((p) => ({
      id: 'pay_' + p.id,
      date: p.paidOn,
      kind: 'payment' as const,
      label: p.invoice ? 'Payment' : 'Payment · on account',
      invoiceId: p.invoice?.id ?? null,
      invoiceNumber: p.invoice?.number ?? null,
      billed: 0,
      paid: Number(p.amount),
      balance: 0,
      bankLinked: p.txnId !== null,
      bankDate: p.txn?.txnDate ?? null,
      unallocatedPaymentId: p.invoiceId ? null : p.id,
    })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || (a.kind === 'invoice' ? -1 : 1))

  let running = 0
  for (const e of entries) {
    running += e.billed - e.paid
    e.balance = running
  }

  // Month-on-month paid: recorded payments + unconfirmed statement spend, last 12 months
  const monthMap = new Map<string, number>()
  for (const p of payments) {
    const key = p.paidOn.toISOString().slice(0, 7)
    monthMap.set(key, (monthMap.get(key) ?? 0) + Number(p.amount))
  }
  for (const t of unconfirmedTxns) {
    const key = t.txnDate.toISOString().slice(0, 7)
    monthMap.set(key, (monthMap.get(key) ?? 0) + Number(t.amount))
  }
  const monthKeys = Array.from(monthMap.keys()).sort()
  const months = monthKeys.slice(-12).map((key) => {
    const [yr, mo] = key.split('-')
    return {
      key,
      label: new Date(Number(yr), Number(mo) - 1).toLocaleDateString('en-IN', { month: 'short' }),
      year: yr.slice(2),
      amount: monthMap.get(key) ?? 0,
    }
  })

  const openInvoiceOptions = vendor.invoices
    .filter((inv) => ['unpaid', 'partially_paid', 'overdue'].includes(inv.status))
    .map((inv) => ({
      id: inv.id,
      label: `${inv.number} · ${inr(Number(inv.total - inv.amountPaid))} due`,
    }))

  const summaryCards = [
    { label: 'Billed', value: inr(billed), color: 'var(--text)' },
    { label: 'Paid', value: inr(paidTotal), color: '#1f8a5f' },
    { label: 'Balance due', value: inr(balanceDue), color: 'var(--text)' },
    { label: 'Overdue', value: inr(overdueAmount), color: overdueAmount > 0 ? 'var(--danger-text)' : 'var(--text)' },
    { label: 'Credit balance', value: inr(creditBalance), color: creditBalance > 0 ? '#6b4bc4' : 'var(--text)' },
    ...(uninvoicedSpend > 0
      ? [{ label: 'Uninvoiced bank spend', value: inr(uninvoicedSpend), color: '#b5760f' }]
      : []),
  ]

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <Link href="/vendors" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>← Vendors</Link>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '6px 0 0' }}>{vendor.name}</h1>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
            <GstinEditor vendorId={vendor.id} gstin={vendor.gstin} />
            {linkedPayees.map((p) => (
              <span key={p.id} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 99, background: '#f1edfb', color: '#6b4bc4', fontWeight: 600 }}>
                Payee: {p.upiId ?? p.name}
              </span>
            ))}
          </div>
        </div>
        <RecordPaymentForm vendorId={vendor.id} openInvoices={openInvoiceOptions} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 20 }}>
        {summaryCards.map((card) => (
          <div key={card.label} style={{ background: 'var(--surface)', borderRadius: 10, padding: '14px 16px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 5 }}>{card.label}</div>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: mono, color: card.color }}>{card.value}</div>
          </div>
        ))}
      </div>

      {months.length > 0 && (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '16px 20px', marginBottom: 20 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>
            Paid month on month
            <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>
              recorded payments + statement spend from linked payees
            </span>
          </div>
          <MonthlyChart months={months} />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Ledger</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Invoices post as billed · payments as paid</span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--surface2)' }}>
                    {['Date', 'Entry', 'Billed', 'Paid', 'Balance'].map((h, i) => (
                      <th key={h} style={{ padding: '8px 16px', textAlign: i >= 2 ? 'right' : 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {entries.length === 0 && (
                    <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>No activity yet.</td></tr>
                  )}
                  {entries.map((e) => (
                    <tr key={e.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                      <td style={{ padding: '9px 16px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDate(e.date)}</td>
                      <td style={{ padding: '9px 16px', fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text)' }}>{e.label}</span>
                        {e.invoiceNumber && (
                          <Link href={`/invoices/${e.invoiceId}`} style={{ fontFamily: mono, fontSize: 12, color: 'var(--brand)', fontWeight: 600, textDecoration: 'none', marginLeft: 6 }}>
                            {e.invoiceNumber}
                          </Link>
                        )}
                        {e.kind === 'payment' && (
                          <span style={{ marginLeft: 8, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            {e.bankLinked ? (
                              <span style={{ fontSize: 10.5, padding: '1px 7px', borderRadius: 99, background: '#e6f4ee', color: '#1f8a5f', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                ✓ Bank{e.bankDate ? ` · ${formatDate(e.bankDate)}` : ''}
                              </span>
                            ) : (
                              <span style={{ fontSize: 10.5, padding: '1px 7px', borderRadius: 99, background: '#faf1de', color: '#b5760f', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                Not in statement yet
                              </span>
                            )}
                            {e.unallocatedPaymentId && (
                              <AllocateControl paymentId={e.unallocatedPaymentId} openInvoices={openInvoiceOptions} />
                            )}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '9px 16px', textAlign: 'right', fontFamily: mono, fontSize: 12.5, color: 'var(--text)' }}>
                        {e.billed > 0 ? inr(e.billed) : ''}
                      </td>
                      <td style={{ padding: '9px 16px', textAlign: 'right', fontFamily: mono, fontSize: 12.5, color: '#1f8a5f' }}>
                        {e.paid > 0 ? inr(e.paid) : ''}
                      </td>
                      <td style={{ padding: '9px 16px', textAlign: 'right', fontFamily: mono, fontSize: 12.5, fontWeight: 600, color: e.balance < 0 ? '#6b4bc4' : 'var(--text)' }}>
                        {inr(e.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {entries.length > 0 && (
                  <tfoot>
                    <tr style={{ background: 'var(--surface2)' }}>
                      <td colSpan={4} style={{ padding: '9px 16px', fontSize: 12, color: 'var(--text-muted)' }}>
                        Balance due{unallocated > 0 ? ` · ${inr(unallocated)} on account, allocate to an open invoice` : ''}
                      </td>
                      <td style={{ padding: '9px 16px', textAlign: 'right', fontFamily: mono, fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                        {inr(balanceDue)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {linkedPayees.length > 0 && (
            <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Bank Transactions</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Every debit reaching this vendor via its linked payee — confirmed ones are also in the ledger above
                </span>
              </div>
              <div style={{ overflowX: 'auto', maxHeight: 360, overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: 'var(--surface2)' }}>
                      {['Date', 'Description', 'Amount', 'State'].map((h, i) => (
                        <th key={h} style={{ padding: '8px 16px', textAlign: i === 2 ? 'right' : 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: 'var(--surface2)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {payeeTxns.length === 0 && (
                      <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>No bank transactions yet.</td></tr>
                    )}
                    {payeeTxns.map((t) => {
                      const s = txnStateStyle[t.matchState] ?? txnStateStyle.unmatched
                      return (
                        <tr key={t.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                          <td style={{ padding: '8px 16px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDate(t.txnDate)}</td>
                          <td style={{ padding: '8px 16px', fontSize: 12, color: 'var(--text-mid)', fontFamily: mono, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {t.partyName ?? t.description}
                          </td>
                          <td style={{ padding: '8px 16px', textAlign: 'right', fontFamily: mono, fontSize: 12.5, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap' }}>
                            {inr(Number(t.amount))}
                          </td>
                          <td style={{ padding: '8px 16px' }}>
                            <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 600, background: s.bg, color: s.color, whiteSpace: 'nowrap' }}>{s.label}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Invoices</span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface2)' }}>
                  {['Invoice #', 'Date', 'Due', 'Total', 'Remaining', 'Status'].map((h) => (
                    <th key={h} style={{ padding: '8px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vendor.invoices.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>No invoices.</td></tr>
                )}
                {vendor.invoices.map((inv) => (
                  <tr key={inv.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '9px 16px' }}>
                      <Link href={`/invoices/${inv.id}`} style={{ fontFamily: mono, fontSize: 12.5, color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>{inv.number && inv.number.trim() ? inv.number : '(no number)'}</Link>
                    </td>
                    <td style={{ padding: '9px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{formatDate(inv.issueDate)}</td>
                    <td style={{ padding: '9px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{inv.dueDate ? formatDate(inv.dueDate) : '—'}</td>
                    <td style={{ padding: '9px 16px', fontFamily: mono, fontSize: 12.5, color: 'var(--text)' }}>{inr(Number(inv.total))}</td>
                    <td style={{ padding: '9px 16px', fontFamily: mono, fontSize: 12.5, fontWeight: 600, color: Number(inv.total - inv.amountPaid) > 0 ? 'var(--text)' : 'var(--success-text)' }}>
                      {inr(Number(inv.total - inv.amountPaid))}
                    </td>
                    <td style={{ padding: '9px 16px' }}>
                      <Chip status={inv.status as InvoiceStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12, color: 'var(--text)' }}>Contact</div>
            {vendor.email && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)', width: 50 }}>Email</span>
                <a href={`mailto:${vendor.email}`} style={{ fontSize: 12.5, color: 'var(--brand)', textDecoration: 'none' }}>{vendor.email}</a>
              </div>
            )}
            {vendor.phone && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)', width: 50 }}>Phone</span>
                <span style={{ fontSize: 12.5, color: 'var(--text)' }}>{vendor.phone}</span>
              </div>
            )}
            {!vendor.email && !vendor.phone && (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No contact info.</div>
            )}
          </div>

          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12, color: 'var(--text)' }}>Bank Accounts</div>
            {vendor.bankAccounts.length === 0 && (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No bank accounts on file.</div>
            )}
            {vendor.bankAccounts.map((acct) => (
              <div key={acct.id} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border3)', marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{acct.bankName}</span>
                  {acct.isPrimary && (
                    <span style={{ fontSize: 10.5, background: 'var(--brand-tint)', color: 'var(--brand)', borderRadius: 4, padding: '1px 6px', fontWeight: 600 }}>Primary</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: mono }}>
                  ••••{acct.last4} {acct.ifsc ? `· ${acct.ifsc}` : ''}
                </div>
                {acct.nickname && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>{acct.nickname}</div>}
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Added {formatDate(acct.addedAt)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
