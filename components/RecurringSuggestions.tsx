'use client'

import { useEffect, useState } from 'react'

type Candidate = {
  payeeId: string
  name: string
  count: number
  medianAmount: number
  suggestedCategory: string
  suggestedLabel: string
  sampleDescription: string
  firstDate: string
  lastDate: string
}

function inr(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

export function RecurringSuggestions() {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch('/api/reconciliation/recurring')
      .then((r) => r.json())
      .then((d) => setCandidates(d.candidates ?? []))
      .catch(() => setCandidates([]))
  }, [])

  async function confirm(c: Candidate) {
    setBusyId(c.payeeId)
    try {
      const res = await fetch('/api/reconciliation/bulk-categorise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: c.suggestedCategory, payeeIds: [c.payeeId] }),
      })
      if (res.ok) setDismissed((prev) => new Set(prev).add(c.payeeId))
    } finally {
      setBusyId(null)
    }
  }

  function dismiss(payeeId: string) {
    setDismissed((prev) => new Set(prev).add(payeeId))
  }

  const visible = (candidates ?? []).filter((c) => !dismissed.has(c.payeeId))
  if (candidates !== null && visible.length === 0) return null

  return (
    <div
      style={{
        background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)',
        boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 16, overflow: 'hidden',
      }}
    >
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)' }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Looks recurring</div>
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
          Same payee, similar amount, on a regular cadence — confirm once and every future statement categorises it automatically.
        </div>
      </div>
      {candidates === null ? (
        <div style={{ padding: 20, fontSize: 12.5, color: 'var(--text-muted)' }}>Checking transaction history…</div>
      ) : (
        <div>
          {visible.map((c) => (
            <div
              key={c.payeeId}
              style={{
                display: 'flex', alignItems: 'center', gap: 14, padding: '12px 20px',
                borderBottom: '1px solid var(--border3)', flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{c.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {c.count} payments · ~{inr(c.medianAmount)} each · {c.firstDate} to {c.lastDate}
                </div>
              </div>
              <div
                style={{
                  fontSize: 11.5, fontWeight: 600, padding: '4px 10px', borderRadius: 99,
                  background: 'var(--brand-tint)', color: 'var(--brand)', whiteSpace: 'nowrap',
                }}
              >
                {c.suggestedLabel}
              </div>
              <button
                onClick={() => confirm(c)}
                disabled={busyId === c.payeeId}
                style={{
                  padding: '7px 14px', background: 'var(--brand)', color: '#fff', border: 'none',
                  borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: busyId === c.payeeId ? 'default' : 'pointer',
                  opacity: busyId === c.payeeId ? 0.6 : 1, whiteSpace: 'nowrap',
                }}
              >
                Always categorise this way
              </button>
              <button
                onClick={() => dismiss(c.payeeId)}
                disabled={busyId === c.payeeId}
                style={{
                  padding: '7px 10px', background: 'transparent', color: 'var(--text-muted)', border: 'none',
                  fontSize: 12, cursor: 'pointer',
                }}
              >
                Not recurring
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
