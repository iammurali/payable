'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function GstinEditor({ vendorId, gstin }: { vendorId: string; gstin: string | null }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(gstin ?? '')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    const res = await fetch(`/api/vendors/${vendorId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gstin: value }),
    })
    setBusy(false)
    if (res.ok) {
      setEditing(false)
      router.refresh()
    }
  }

  if (!editing) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {gstin ? (
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: "'IBM Plex Mono', monospace" }}>GSTIN: {gstin}</span>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--warning-text)' }}>No GSTIN on file</span>
        )}
        <button
          onClick={() => setEditing(true)}
          style={{ padding: '1px 8px', background: 'var(--surface2)', color: 'var(--brand)', border: '1px solid var(--border)', borderRadius: 5, cursor: 'pointer', fontSize: 11 }}
        >
          {gstin ? 'Edit' : 'Add GSTIN'}
        </button>
      </span>
    )
  }

  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="27AABCA1234F1Z5"
        autoFocus
        style={{ padding: '3px 6px', fontSize: 11.5, fontFamily: "'IBM Plex Mono', monospace", borderRadius: 5, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', width: 150 }}
      />
      <button onClick={save} disabled={busy}
        style={{ padding: '3px 10px', background: '#e6f4ee', color: '#1f8a5f', border: '1px solid #bfe4d3', borderRadius: 5, cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
        {busy ? '…' : 'Save'}
      </button>
      <button onClick={() => { setEditing(false); setValue(gstin ?? '') }} disabled={busy}
        style={{ padding: '3px 6px', background: 'none', color: 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: 11.5 }}>
        Cancel
      </button>
    </span>
  )
}
