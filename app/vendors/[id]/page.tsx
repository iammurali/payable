export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { Chip } from '@/components/ui/Chip'
import { InvoiceStatus } from '@/app/generated/prisma/client'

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

  let outstanding = 0
  let overdueAmount = 0
  let openInvoiceCount = 0
  for (const inv of vendor.invoices) {
    if (!['paid', 'pending_review'].includes(inv.status)) {
      const rem = Number(inv.total - inv.amountPaid)
      outstanding += rem
      openInvoiceCount++
      if (inv.status === 'overdue') overdueAmount += rem
    }
  }
  const upcoming = outstanding - overdueAmount

  const summaryCards = [
    { label: 'Outstanding', value: inr(outstanding), color: 'var(--text)' },
    { label: 'Overdue', value: inr(overdueAmount), color: overdueAmount > 0 ? '#b3322b' : 'var(--text)' },
    { label: 'Upcoming', value: inr(upcoming), color: 'var(--text)' },
  ]

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ marginBottom: 16 }}>
        <Link href="/vendors" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>← Vendors</Link>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '6px 0 0' }}>{vendor.name}</h1>
        {vendor.gstin && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace", marginTop: 2 }}>GSTIN: {vendor.gstin}</div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14, marginBottom: 20 }}>
        {summaryCards.map((card) => (
          <div key={card.label} style={{ background: 'var(--surface)', borderRadius: 10, padding: '16px 18px', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 6 }}>{card.label}</div>
            <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: card.color }}>{card.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16, alignItems: 'start' }}>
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
                    <Link href={`/invoices/${inv.id}`} style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>{inv.number}</Link>
                  </td>
                  <td style={{ padding: '9px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{formatDate(inv.issueDate)}</td>
                  <td style={{ padding: '9px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{inv.dueDate ? formatDate(inv.dueDate) : '—'}</td>
                  <td style={{ padding: '9px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text)' }}>{inr(Number(inv.total))}</td>
                  <td style={{ padding: '9px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, fontWeight: 600, color: Number(inv.total - inv.amountPaid) > 0 ? 'var(--text)' : '#2a7a48' }}>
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
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace" }}>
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
