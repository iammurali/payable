'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { ConfBadge } from '@/components/ui/ConfBadge'

type Suggestion = {
  invoiceNumber: string | null
  vendorName: string | null
  invoiceId: string | null
  amount: number | null
  confidence: 'high' | 'medium' | 'low'
  reason: string | null
  isAccepted: boolean | null
}

type Transaction = {
  id: string
  date: string
  description: string
  amount: number
  direction: string
  matchState: string
  suggestion: Suggestion | null
}

type Stats = {
  matched: number
  total: number
  needsReview: number
  pct: number
}

const matchStateLabels: Record<string, { bg: string; color: string; label: string }> = {
  confirmed: { bg: '#e9f6ee', color: '#2a7a48', label: 'Confirmed' },
  suggested: { bg: '#eef2fd', color: '#2a5fd0', label: 'Suggested' },
  searching: { bg: '#fdf2e3', color: '#9a6212', label: 'Searching' },
  unmatched: { bg: '#f1f2f5', color: '#646b75', label: 'Unmatched' },
  ignored: { bg: '#f1f2f5', color: '#9aa0aa', label: 'Ignored' },
}

export function ReconClient({ stats: initStats, transactions: initTxns }: { stats: Stats; transactions: Transaction[] }) {
  const router = useRouter()
  const [transactions, setTransactions] = useState(initTxns)
  const [stats, setStats] = useState(initStats)
  const [bulkLoading, setBulkLoading] = useState(false)

  function updateTxn(id: string, matchState: string) {
    setTransactions((prev) =>
      prev.map((t) => (t.id === id ? { ...t, matchState } : t))
    )
    const newMatched = transactions.filter((t) => t.matchState === 'confirmed' || (t.id === id && matchState === 'confirmed')).length + (matchState === 'confirmed' ? 1 : 0)
    setStats((s) => ({ ...s, matched: Math.min(newMatched, s.total), pct: Math.round(Math.min(newMatched, s.total) / s.total * 100) }))
  }

  async function confirm(txn: Transaction) {
    const res = await fetch(`/api/transactions/${txn.id}/confirm`, { method: 'POST' })
    if (res.ok) { updateTxn(txn.id, 'confirmed'); router.refresh() }
  }

  async function reject(txn: Transaction) {
    const res = await fetch(`/api/transactions/${txn.id}/reject`, { method: 'POST' })
    if (res.ok) updateTxn(txn.id, 'searching')
  }

  async function ignore(txn: Transaction) {
    const res = await fetch(`/api/transactions/${txn.id}/ignore`, { method: 'POST' })
    if (res.ok) updateTxn(txn.id, 'ignored')
  }

  async function confirmAll() {
    setBulkLoading(true)
    const res = await fetch('/api/reconciliation/confirm-high', { method: 'POST' })
    if (res.ok) {
      router.refresh()
    }
    setBulkLoading(false)
  }

  const hasPendingHigh = transactions.some((t) => t.matchState === 'suggested' && t.suggestion?.confidence === 'high' && t.suggestion?.isAccepted === null)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {stats.matched} of {stats.total} matched · {stats.needsReview} need review
          </div>
          <div style={{ marginTop: 8, height: 6, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', width: 300 }}>
            <div style={{ height: '100%', borderRadius: 99, background: '#2a7a48', width: `${stats.pct}%`, transition: 'width 0.3s' }} />
          </div>
        </div>
        {hasPendingHigh && (
          <button
            onClick={confirmAll}
            disabled={bulkLoading}
            style={{
              padding: '7px 16px', background: 'var(--brand)', color: '#fff',
              border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5,
            }}
          >
            {bulkLoading ? 'Confirming…' : 'Confirm all high confidence'}
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {transactions.map((txn) => {
          const stateStyle = matchStateLabels[txn.matchState] ?? matchStateLabels.unmatched
          const canConfirm = txn.matchState === 'suggested' && txn.suggestion?.invoiceId && txn.suggestion?.isAccepted === null
          const canReject = txn.matchState === 'suggested' && txn.suggestion?.isAccepted === null
          const canIgnore = !['confirmed', 'ignored'].includes(txn.matchState)

          return (
            <div
              key={txn.id}
              style={{
                background: 'var(--surface)', borderRadius: 10, border: '1px solid var(--border)',
                padding: '12px 16px', boxShadow: '0 1px 2px rgba(0,0,0,.06)',
                opacity: txn.matchState === 'ignored' ? 0.6 : 1,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 80, fontSize: 12, color: 'var(--text-muted)' }}>{txn.date}</div>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>{txn.description}</div>
                  {txn.suggestion && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <ConfBadge conf={txn.suggestion.confidence} />
                      <span style={{ color: 'var(--brand)', fontWeight: 500 }}>{txn.suggestion.invoiceNumber}</span>
                      {txn.suggestion.vendorName && <span>· {txn.suggestion.vendorName}</span>}
                      {txn.suggestion.reason && <span style={{ color: 'var(--text-muted)' }}>· {txn.suggestion.reason}</span>}
                    </div>
                  )}
                  {!txn.suggestion && txn.matchState !== 'ignored' && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>No match found</div>
                  )}
                </div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>
                  {inr(txn.amount)}
                </div>
                <div>
                  <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: 11.5, fontWeight: 600, background: stateStyle.bg, color: stateStyle.color }}>
                    {stateStyle.label}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {canConfirm && (
                    <button
                      onClick={() => confirm(txn)}
                      style={{ padding: '5px 12px', background: '#e9f6ee', color: '#2a7a48', border: '1px solid #c3e6d0', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                    >
                      Confirm
                    </button>
                  )}
                  {canReject && (
                    <button
                      onClick={() => reject(txn)}
                      style={{ padding: '5px 12px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                    >
                      Reject
                    </button>
                  )}
                  {canIgnore && (
                    <button
                      onClick={() => ignore(txn)}
                      style={{ padding: '5px 12px', background: 'var(--surface2)', color: 'var(--text-muted)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                    >
                      Ignore
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
