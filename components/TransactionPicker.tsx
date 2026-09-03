'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { labelFor, colorFor } from '@/lib/categories'

export type PickerTxn = {
  id: string
  date: string
  description: string
  payeeName: string | null
  direction: string
  category: string
  amount: number
}

const th: React.CSSProperties = {
  padding: '8px 12px', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)',
  borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap',
}
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 12.5, color: 'var(--text)' }

export function TransactionPicker({ transactions }: { transactions: PickerTxn[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selectedTxns = useMemo(() => transactions.filter((t) => selected.has(t.id)), [transactions, selected])
  const selectedTotal = useMemo(
    () => selectedTxns.reduce((s, t) => s + (t.direction === 'credit' ? t.amount : -t.amount), 0),
    [selectedTxns],
  )
  const allVisibleSelected = transactions.length > 0 && transactions.every((t) => selected.has(t.id))

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelected((prev) => {
      if (allVisibleSelected) return new Set()
      const next = new Set(prev)
      transactions.forEach((t) => next.add(t.id))
      return next
    })
  }

  async function createCard() {
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    const res = await fetch('/api/dashboard-cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), txnIds: Array.from(selected) }),
    })
    setBusy(false)
    if (res.ok) {
      router.push('/dashboard')
    } else {
      setError((await res.json().catch(() => null))?.error ?? 'Could not create card')
    }
  }

  return (
    <div style={{ paddingBottom: selected.size > 0 ? 72 : 0 }}>
      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div className="table-scroll">
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                <th style={{ ...th, width: 32 }}>
                  <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} />
                </th>
                <th style={{ ...th, textAlign: 'left' }}>Date</th>
                <th style={{ ...th, textAlign: 'left' }}>Description</th>
                <th style={{ ...th, textAlign: 'left' }}>Category</th>
                <th style={{ ...th, textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 && (
                <tr><td colSpan={5} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>No categorized transactions match these filters.</td></tr>
              )}
              {transactions.map((t) => {
                const meta = colorFor(t.category)
                const checked = selected.has(t.id)
                return (
                  <tr
                    key={t.id}
                    onClick={() => toggle(t.id)}
                    style={{ borderBottom: '1px solid var(--border3)', background: checked ? 'var(--brand-tint)' : undefined, cursor: 'pointer' }}
                  >
                    <td style={{ ...td, padding: '8px 12px' }} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={checked} onChange={() => toggle(t.id)} />
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap', color: 'var(--text-mid)' }}>{formatDate(t.date)}</td>
                    <td style={td}>
                      {t.payeeName ?? t.description}
                    </td>
                    <td style={td}>
                      <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: meta.color, marginRight: 6 }} />
                      {labelFor(t.category)}
                    </td>
                    <td style={{ ...td, textAlign: 'right', fontFamily: "'IBM Plex Mono', monospace", fontWeight: 600, color: t.direction === 'credit' ? '#1f8a5f' : 'var(--text)' }}>
                      {t.direction === 'credit' ? '+' : '−'}{inr(t.amount)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selected.size > 0 && (
        <div
          style={{
            position: 'sticky', bottom: 0, zIndex: 50, marginTop: 12, marginLeft: -24, marginRight: -24, width: 'calc(100% + 48px)',
            background: 'var(--surface)', borderTop: '1px solid var(--border)', boxShadow: '0 -2px 10px rgba(0,0,0,.12)',
            padding: '12px 24px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{selected.size} selected</span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, fontWeight: 700, color: selectedTotal >= 0 ? '#1f8a5f' : 'var(--text)' }}>
            Net {inr(selectedTotal)}
          </span>

          {!naming ? (
            <button onClick={() => setNaming(true)} style={{ marginLeft: 'auto', padding: '7px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}>
              Create card from selection
            </button>
          ) : (
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name this card…"
                style={{ padding: '7px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)', width: 220 }}
              />
              <button onClick={createCard} disabled={busy || !name.trim()}
                style={{ padding: '7px 16px', background: '#1f8a5f', color: '#fff', border: 'none', borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: busy ? 'default' : 'pointer', opacity: busy || !name.trim() ? 0.7 : 1 }}>
                {busy ? 'Saving…' : 'Save card'}
              </button>
              <button onClick={() => { setNaming(false); setError(null) }} disabled={busy}
                style={{ padding: '7px 10px', background: 'none', color: 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: 12.5 }}>
                Cancel
              </button>
            </span>
          )}
          {error && <span style={{ fontSize: 12, color: 'var(--danger-text)', width: '100%' }}>{error}</span>}
        </div>
      )}
    </div>
  )
}
