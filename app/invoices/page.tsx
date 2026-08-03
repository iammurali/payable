export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { Chip } from '@/components/ui/Chip'
import { InvoiceStatus } from '@/app/generated/prisma/client'

const statusFilters = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'pending_review' },
  { label: 'Unpaid', value: 'unpaid' },
  { label: 'Overdue', value: 'overdue' },
  { label: 'Partial', value: 'partially_paid' },
  { label: 'Paid', value: 'paid' },
]

async function getInvoices(status: string, q: string) {
  const org = await getDefaultOrg()
  if (!org) return []

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = { orgId: org.id }
  if (status && status !== 'all') where.status = status as InvoiceStatus
  if (q) {
    where.OR = [
      { number: { contains: q, mode: 'insensitive' } },
      { vendor: { name: { contains: q, mode: 'insensitive' } } },
    ]
  }

  return prisma.invoice.findMany({
    where,
    include: { vendor: true },
    orderBy: { createdAt: 'desc' },
  })
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>
}) {
  if (!(await getDefaultOrg())) redirect('/onboarding')
  const sp = await searchParams
  const status = sp.status ?? 'all'
  const q = sp.q ?? ''
  const invoices = await getInvoices(status, q)

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Invoices</h1>
        <Link
          href="/upload"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'var(--brand)', color: '#fff',
            borderRadius: 7, padding: '7px 14px',
            fontWeight: 600, fontSize: 12.5, textDecoration: 'none',
          }}
        >
          <svg width="12" height="12" fill="none" viewBox="0 0 12 12">
            <path d="M6 1v8M2.5 4L6 0.5 9.5 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M1 10h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Upload Invoice
        </Link>
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {statusFilters.map((f) => (
          <Link
            key={f.value}
            href={`/invoices?status=${f.value}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
            style={{
              padding: '5px 12px', borderRadius: 99,
              background: status === f.value ? 'var(--brand)' : 'var(--surface)',
              color: status === f.value ? '#fff' : 'var(--text-mid)',
              border: `1px solid ${status === f.value ? 'var(--brand)' : 'var(--border)'}`,
              fontSize: 12.5, fontWeight: 500, textDecoration: 'none',
            }}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div className="table-scroll">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--surface2)' }}>
              {['Invoice #', 'Vendor', 'Issue Date', 'Due Date', 'Tax', 'Amount', 'Status'].map((h) => (
                <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {invoices.length === 0 && (
              <tr>
                <td colSpan={7} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  No invoices found.
                </td>
              </tr>
            )}
            {invoices.map((inv) => (
              <tr key={inv.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                <td style={{ padding: '10px 16px' }}>
                  <Link href={`/invoices/${inv.id}`} style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>
                    {inv.number && inv.number.trim() ? inv.number : '(no number)'}
                  </Link>
                </td>
                <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text)' }}>
                  <Link href={`/vendors/${inv.vendorId}`} style={{ color: 'var(--text)', textDecoration: 'none' }}>{inv.vendor.name}</Link>
                </td>
                <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{formatDate(inv.issueDate)}</td>
                <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{inv.dueDate ? formatDate(inv.dueDate) : '—'}</td>
                <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text-mid)' }}>{inr(Number(inv.tax))}</td>
                <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{inr(Number(inv.total))}</td>
                <td style={{ padding: '10px 16px' }}>
                  <Chip status={inv.status as 'unpaid' | 'paid' | 'overdue' | 'partially_paid' | 'pending_review'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  )
}
