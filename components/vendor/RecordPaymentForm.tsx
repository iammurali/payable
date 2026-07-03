'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type InvoiceOption = { id: string; label: string }

export function RecordPaymentForm({ vendorId, openInvoices }: { vendorId: string; openInvoices: InvoiceOption[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(new Date().toISOString().split('T')[0])
  const [invoiceId, setInvoiceId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    const paise = Math.round(parseFloat(amount) * 100)
    if (!paise || paise <= 0) { setError('Enter a valid amount'); return }
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/vendors/${vendorId}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: paise, paidOn, invoiceId: invoiceId || undefined }),
    })
    setBusy(false)
    if (res.ok) {
      setOpen(false)
      setAmount('')
      setInvoiceId('')
      router.refresh()
    } else {
      setError((await res.json().catch(() => null))?.error ?? 'Could not record payment')
    }
  }

  const inputStyle: React.CSSProperties = {
    padding: '6px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--border)',
    background: 'var(--surface)', color: 'var(--text)',
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        style={{ padding: '7px 14px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5 }}>
        Record payment
      </button>
    )
  }

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', boxShadow: '0 1px 2px rgba(0,0,0,.06)' }}>
      <input type="number" placeholder="Amount (₹)" value={amount} min="0" step="0.01"
        onChange={(e) => setAmount(e.target.value)} style={{ ...inputStyle, width: 130 }} autoFocus />
      <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} style={inputStyle} />
      <select value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} style={{ ...inputStyle, maxWidth: 260, cursor: 'pointer' }}>
        <option value="">On account (no invoice)</option>
        {openInvoices.map((inv) => <option key={inv.id} value={inv.id}>{inv.label}</option>)}
      </select>
      <button onClick={submit} disabled={busy}
        style={{ padding: '6px 14px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5 }}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      <button onClick={() => setOpen(false)} disabled={busy}
        style={{ padding: '6px 10px', background: 'none', color: 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: 12.5 }}>
        Cancel
      </button>
      {error && <span style={{ fontSize: 12, color: 'var(--danger-text, #b3322b)' }}>{error}</span>}
    </div>
  )
}
