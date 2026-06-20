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

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ marginBottom: 16 }}>
        <Link href="/invoices" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>
          ← Invoices
        </Link>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '6px 0 0' }}>Invoice {inv.number}</h1>
      </div>

      <InvoiceDetail invoice={invoiceData} />
    </div>
  )
}
