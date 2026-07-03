export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { InvoiceDetail } from '@/components/invoices/InvoiceDetail'
import { InvoiceStatus } from '@/app/generated/prisma/client'

function buildTimeline(inv: {
  issueDate: Date
  dueDate: Date | null
  status: InvoiceStatus
  paidVia: string | null
}) {
  const timeline: Array<{ label: string; date: string }> = []
  timeline.push({ label: 'Uploaded & extracted', date: inv.issueDate.toISOString().split('T')[0] })
  if (inv.status !== 'pending_review') {
    timeline.push({ label: 'Confirmed — marked Unpaid', date: inv.issueDate.toISOString().split('T')[0] })
  }
  if (inv.status === 'overdue' && inv.dueDate) {
    timeline.push({ label: 'Became overdue', date: inv.dueDate.toISOString().split('T')[0] })
  }
  if (inv.status === 'partially_paid' && inv.paidVia) {
    timeline.push({ label: 'Partial payment recorded', date: inv.paidVia })
  }
  if (inv.status === 'paid' && inv.paidVia) {
    timeline.push({ label: 'Paid in full', date: inv.paidVia })
  }
  return timeline
}

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await prisma.invoice.findUnique({
    where: { id },
    include: {
      vendor: {
        include: {
          bankAccounts: { where: { isPrimary: true, active: true }, take: 1 },
        },
      },
    },
  })
  if (!inv) notFound()

  const primaryAccount = inv.vendor.bankAccounts[0] ?? null

  const invoiceData = {
    id: inv.id,
    number: inv.number,
    status: inv.status,
    issueDate: inv.issueDate.toISOString().split('T')[0],
    dueDate: inv.dueDate ? inv.dueDate.toISOString().split('T')[0] : null,
    subtotal: Number(inv.subtotal),
    tax: Number(inv.tax),
    total: Number(inv.total),
    amountPaid: Number(inv.amountPaid),
    amountRemaining: Number(inv.total - inv.amountPaid),
    paidVia: inv.paidVia,
    source: inv.source,
    vendor: { id: inv.vendor.id, name: inv.vendor.name, gstin: inv.vendor.gstin },
    payToAccount: primaryAccount ? { bankName: primaryAccount.bankName, last4: primaryAccount.last4 } : null,
    timeline: buildTimeline(inv),
  }

  const hasDoc = !!inv.fileUrl

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ marginBottom: 16 }}>
        <Link href="/invoices" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>
          ← Invoices
        </Link>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '6px 0 0' }}>Invoice {inv.number}</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: hasDoc ? '1fr 420px' : '1fr', gap: 20, alignItems: 'start' }}>
        <InvoiceDetail invoice={invoiceData} />

        {hasDoc && (
          <div style={{ position: 'sticky', top: 16, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>Source document</span>
              <a href={inv.fileUrl!} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: 'var(--brand)', textDecoration: 'none', fontWeight: 500 }}>Open ↗</a>
            </div>
            {inv.fileType === 'image' ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={inv.fileUrl!} alt="Source invoice" style={{ width: '100%', display: 'block', maxHeight: 600, objectFit: 'contain', background: 'var(--app-bg)' }} />
            ) : (
              <iframe src={inv.fileUrl!} style={{ width: '100%', height: 560, border: 'none', display: 'block' }} title="Source invoice PDF" />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
