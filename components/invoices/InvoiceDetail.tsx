'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { Chip } from '@/components/ui/Chip'

type Invoice = {
  id: string
  number: string
  status: string
  issueDate: string
  dueDate: string | null
  subtotal: number
  tax: number
  total: number
  amountPaid: number
  amountRemaining: number
  paidVia: string | null
  source: string
  vendor: { id: string; name: string; gstin: string | null }
  payToAccount: { bankName: string; last4: string } | null
  timeline: Array<{ label: string; date: string }>
}

export function InvoiceDetail({ invoice }: { invoice: Invoice }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showPayModal, setShowPayModal] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0])
  const [paying, setPaying] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const [form, setForm] = useState({
    number: invoice.number,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate ?? '',
    subtotal: String(invoice.subtotal / 100),
    tax: String(invoice.tax / 100),
    total: String(invoice.total / 100),
  })

  async function handleSave() {
    setSaving(true)
    try {
      await fetch(`/api/invoices/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          number: form.number,
          issueDate: form.issueDate,
          dueDate: form.dueDate || null,
          subtotal: Math.round(parseFloat(form.subtotal) * 100),
          tax: Math.round(parseFloat(form.tax) * 100),
          total: Math.round(parseFloat(form.total) * 100),
          confirmed: true,
        }),
      })
      setEditing(false)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  async function handlePay() {
    setPaying(true)
    try {
      await fetch(`/api/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Math.round(parseFloat(payAmount) * 100),
          paidOn: payDate,
        }),
      })
      setShowPayModal(false)
      setPayAmount('')
      router.refresh()
    } finally {
      setPaying(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await fetch(`/api/invoices/${invoice.id}`, { method: 'DELETE' })
      router.push('/invoices')
    } finally {
      setDeleting(false)
    }
  }

  const field = (label: string, val: React.ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--border3)' }}>
      <span style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 500 }}>{label}</span>
      <span style={{ fontSize: 12.5, color: 'var(--text)', fontWeight: 500, textAlign: 'right' }}>{val}</span>
    </div>
  )

  return (
    <div className="invoice-inner-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '20px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>{invoice.number}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>{invoice.vendor.name}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Chip status={invoice.status as 'unpaid' | 'paid' | 'overdue' | 'partially_paid' | 'pending_review'} />
              {!editing && !confirmDelete && (
                <button
                  onClick={() => setEditing(true)}
                  style={{ padding: '5px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', cursor: 'pointer', fontSize: 12.5, color: 'var(--text-mid)' }}
                >
                  Edit
                </button>
              )}
              {!editing && !confirmDelete && (
                <button
                  onClick={() => setConfirmDelete(true)}
                  style={{ padding: '5px 12px', border: '1px solid var(--delete-border)', borderRadius: 6, background: 'var(--surface)', cursor: 'pointer', fontSize: 12.5, color: 'var(--delete-color)' }}
                >
                  Delete
                </button>
              )}
              {confirmDelete && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12.5, color: 'var(--delete-color)', fontWeight: 500 }}>Delete this invoice?</span>
                  <button
                    onClick={handleDelete}
                    disabled={deleting}
                    style={{ padding: '5px 12px', background: 'var(--delete-color)', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}
                  >
                    {deleting ? 'Deleting…' : 'Yes, delete'}
                  </button>
                  <button
                    onClick={() => setConfirmDelete(false)}
                    style={{ padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', cursor: 'pointer', fontSize: 12.5, color: 'var(--text-mid)' }}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {editing ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Invoice #', key: 'number', type: 'text' },
                { label: 'Issue Date', key: 'issueDate', type: 'date' },
                { label: 'Due Date', key: 'dueDate', type: 'date' },
                { label: 'Subtotal (₹)', key: 'subtotal', type: 'number' },
                { label: 'Tax (₹)', key: 'tax', type: 'number' },
                { label: 'Total (₹)', key: 'total', type: 'number' },
              ].map((f) => (
                <div key={f.key} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <label style={{ fontSize: 12.5, color: 'var(--text-muted)', width: 120, flexShrink: 0 }}>{f.label}</label>
                  <input
                    type={f.type}
                    value={form[f.key as keyof typeof form]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    style={{ flex: 1, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--surface2)', color: 'var(--text)', outline: 'none', fontFamily: f.type === 'number' ? "'JetBrains Mono', monospace" : 'inherit' }}
                  />
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  style={{ padding: '7px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5 }}
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  onClick={() => setEditing(false)}
                  style={{ padding: '7px 16px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 7, cursor: 'pointer', fontSize: 12.5, color: 'var(--text-mid)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div>
              {field('Vendor', <a href={`/vendors/${invoice.vendor.id}`} style={{ color: 'var(--brand)', textDecoration: 'none' }}>{invoice.vendor.name}</a>)}
              {invoice.vendor.gstin && field('GSTIN', <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{invoice.vendor.gstin}</span>)}
              {field('Issue Date', invoice.issueDate)}
              {field('Due Date', invoice.dueDate ?? '—')}
              {field('Source', invoice.source)}
            </div>
          )}
        </div>

        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '20px 24px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12, color: 'var(--text)' }}>Amounts</div>
          {field('Subtotal', <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{inr(invoice.subtotal)}</span>)}
          {field('Tax (GST)', <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{inr(invoice.tax)}</span>)}
          {field('Total', <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, fontSize: 14 }}>{inr(invoice.total)}</span>)}
          {field('Paid', <span style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--success-text)' }}>{inr(invoice.amountPaid)}</span>)}
          {field('Remaining', <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, color: invoice.amountRemaining > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}>{inr(invoice.amountRemaining)}</span>)}
          {invoice.paidVia && field('Paid via', invoice.paidVia)}

          {invoice.payToAccount && (
            <div style={{ marginTop: 12, padding: '10px 12px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border3)' }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 3 }}>Pay to</div>
              <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)' }}>
                {invoice.payToAccount.bankName} ••••{invoice.payToAccount.last4}
              </div>
            </div>
          )}

          {invoice.status !== 'paid' && (
            <button
              onClick={() => setShowPayModal(true)}
              style={{ marginTop: 14, width: '100%', padding: '8px 0', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
            >
              Record Payment
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14, color: 'var(--text)' }}>Timeline</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {invoice.timeline.map((item, i) => (
              <div key={i} style={{ display: 'flex', gap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--brand)', border: '2px solid var(--brand-tint)', flexShrink: 0, marginTop: 2 }} />
                  {i < invoice.timeline.length - 1 && <div style={{ width: 1, flex: 1, background: 'var(--border)', margin: '3px 0' }} />}
                </div>
                <div style={{ paddingBottom: i < invoice.timeline.length - 1 ? 14 : 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)' }}>{item.label}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 1 }}>{item.date}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text)' }}>Vendor</div>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{invoice.vendor.name}</div>
          {invoice.vendor.gstin && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3, fontFamily: "'JetBrains Mono', monospace" }}>GSTIN: {invoice.vendor.gstin}</div>
          )}
          <a href={`/vendors/${invoice.vendor.id}`} style={{ display: 'inline-block', marginTop: 10, fontSize: 12.5, color: 'var(--brand)', textDecoration: 'none' }}>
            View vendor →
          </a>
        </div>
      </div>

      {showPayModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 14, padding: '24px 28px', width: 360, boxShadow: '0 8px 32px rgba(0,0,0,.18)' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 16 }}>Record Payment</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12.5, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Amount (₹)</label>
                <input
                  type="number"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={String(invoice.amountRemaining / 100)}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 7, fontSize: 14, fontFamily: "'JetBrains Mono', monospace", color: 'var(--text)', outline: 'none', background: 'var(--surface2)' }}
                />
              </div>
              <div>
                <label style={{ fontSize: 12.5, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Date</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 7, fontSize: 13, color: 'var(--text)', outline: 'none', background: 'var(--surface2)' }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <button
                onClick={handlePay}
                disabled={paying || !payAmount}
                style={{ flex: 1, padding: '8px 0', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
              >
                {paying ? 'Recording…' : 'Record'}
              </button>
              <button
                onClick={() => setShowPayModal(false)}
                style={{ padding: '8px 16px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--text-mid)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
