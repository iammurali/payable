'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type InvoiceOption = { id: string; label: string }

export function AllocateControl({ paymentId, openInvoices }: { paymentId: string; openInvoices: InvoiceOption[] }) {
  const router = useRouter()
  const [picking, setPicking] = useState(false)
  const [invoiceId, setInvoiceId] = useState('')
  const [busy, setBusy] = useState(false)

  async function allocate() {
    setBusy(true)
    const res = await fetch(`/api/payments/${paymentId}/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId }),
    })
    setBusy(false)
    if (res.ok) {
      setPicking(false)
      router.refresh()
    }
  }

  if (openInvoices.length === 0) return null

  if (!picking) {
    return (
      <button onClick={() => setPicking(true)}
        style={{ padding: '3px 10px', background: 'var(--surface2)', color: 'var(--brand)', border: '1px solid var(--border)', borderRadius: 5, cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
        Allocate
      </button>
    )
  }

  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <select value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}
        style={{ padding: '3px 6px', fontSize: 11.5, borderRadius: 5, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', maxWidth: 240 }}>
        <option value="">Choose invoice…</option>
        {openInvoices.map((inv) => <option key={inv.id} value={inv.id}>{inv.label}</option>)}
      </select>
      <button onClick={allocate} disabled={!invoiceId || busy}
        style={{ padding: '3px 10px', background: '#e6f4ee', color: '#1f8a5f', border: '1px solid #bfe4d3', borderRadius: 5, cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
        {busy ? '…' : 'Apply'}
      </button>
      <button onClick={() => setPicking(false)} disabled={busy}
        style={{ padding: '3px 6px', background: 'none', color: 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: 11.5 }}>
        Cancel
      </button>
    </span>
  )
}
