'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { labelFor, slugifyCategory } from '@/lib/categories'

export type ReviewPayee = {
  id: string
  name: string
  upiId: string | null
  category: string | null
  count: number
  total: number
  samples: { date: string; description: string; amount: number }[]
}

// Plain-language answers mapped to category keys — the user never has to know
// the jargon. Order roughly matches how often each answer is right.
const ANSWERS: { key: string; title: string; sub: string }[] = [
  { key: 'aggregator_receipt', title: 'A payment company settling our online sales', sub: 'Razorpay, Easebuzz, PayU, Google Pay for Business…' },
  { key: 'marketplace_remittance', title: 'A marketplace or courier remitting our sales', sub: 'Flipkart, Meesho, Amazon, Shiprocket, COD couriers…' },
  { key: 'customer_receipt', title: 'A customer paying us directly', sub: 'A person or business buying from us' },
  { key: 'internal_transfer', title: 'Our own money from another of our accounts', sub: 'Not income — excluded from revenue' },
  { key: 'refund', title: 'A vendor returning money to us', sub: 'Refund or reversal of something we paid' },
]

export function CreditSourceReview({ payees }: { payees: ReviewPayee[] }) {
  const router = useRouter()
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [customOpen, setCustomOpen] = useState(false)
  const [customLabel, setCustomLabel] = useState('')
  const [doneCount, setDoneCount] = useState(0)

  // Confirmed payees drop out via router.refresh(); skipped ones are filtered
  // locally, so the head of the queue is always the current card.
  const queue = payees.filter((p) => !skipped.has(p.id))
  const current: ReviewPayee | undefined = queue[0]

  async function confirm(p: ReviewPayee, category: string) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/payees/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to save')
      setDoneCount((n) => n + 1)
      setCustomOpen(false)
      setCustomLabel('')
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  function skip(p: ReviewPayee) {
    setSkipped((s) => new Set(s).add(p.id))
    setCustomOpen(false)
    setError(null)
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Where is this money from?</div>
        {queue.length > 0 && (
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{queue.length} to review{doneCount > 0 ? ` · ${doneCount} done` : ''}</span>
        )}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: '4px 0 12px' }}>
        One inflow payee at a time — your answer becomes a rule for all its transactions and future statements.
      </div>

      {!current && (
        <div style={{ fontSize: 12.5, color: '#2a7a48', padding: '12px 0' }}>
          All major credit sources are confirmed — nothing left to review.
        </div>
      )}

      {current && (
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{current.name.trim()}</span>
            {current.upiId && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{current.upiId}</span>}
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {current.count} txns · <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{inr(current.total)}</span>
            </span>
          </div>

          <div style={{ margin: '8px 0 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {current.samples.map((s, i) => (
              <div key={i} style={{ background: 'var(--surface2)', border: '1px solid var(--border3)', borderRadius: 7, padding: '6px 10px' }}>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 2 }}>{s.date} · {inr(s.amount)}</div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: 'var(--text-mid)', lineHeight: 1.5, wordBreak: 'break-all' }}>
                  {s.description}
                </div>
              </div>
            ))}
          </div>

          {error && (
            <div style={{ fontSize: 12, color: 'var(--danger-text)', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 7, padding: '6px 10px', marginBottom: 8 }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {ANSWERS.map((a) => (
              <button key={a.key} disabled={saving} onClick={() => confirm(current, a.key)}
                style={{
                  textAlign: 'left', padding: '8px 12px', borderRadius: 8, cursor: saving ? 'wait' : 'pointer',
                  background: current.category === a.key ? 'var(--brand-tint)' : 'var(--surface2)',
                  border: current.category === a.key ? '1px solid var(--brand)' : '1px solid var(--border3)',
                }}>
                <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>
                  {a.title}
                  {current.category === a.key && <span style={{ color: 'var(--brand)', fontWeight: 500, fontSize: 11 }}> · our guess</span>}
                </span>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>{a.sub}</span>
              </button>
            ))}

            {customOpen ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 0' }}>
                <input autoFocus value={customLabel} onChange={(e) => setCustomLabel(e.target.value)}
                  onKeyDown={(e) => {
                    const slug = slugifyCategory(customLabel)
                    if (e.key === 'Enter' && slug) confirm(current, slug)
                    if (e.key === 'Escape') setCustomOpen(false)
                  }}
                  placeholder="Type a category name, e.g. Interest income"
                  style={{ flex: 1, padding: '7px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--brand)', background: 'var(--surface)', color: 'var(--text)' }} />
                <button disabled={!slugifyCategory(customLabel) || saving} onClick={() => confirm(current, slugifyCategory(customLabel))}
                  style={{ padding: '7px 14px', fontSize: 12, fontWeight: 600, borderRadius: 7, border: 'none', background: 'var(--brand)', color: '#fff', cursor: 'pointer' }}>
                  Save
                </button>
                <button onClick={() => setCustomOpen(false)}
                  style={{ padding: '7px 8px', fontSize: 12, borderRadius: 7, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            ) : (
              <button disabled={saving} onClick={() => setCustomOpen(true)}
                style={{ textAlign: 'left', padding: '8px 12px', borderRadius: 8, cursor: 'pointer', background: 'transparent', border: '1px dashed var(--border)', color: 'var(--text-mid)', fontSize: 12.5 }}>
                Something else — I&apos;ll name it myself
                {current.category && !ANSWERS.some((a) => a.key === current.category) && (
                  <span style={{ color: 'var(--text-muted)', fontSize: 11 }}> (currently {labelFor(current.category)})</span>
                )}
              </button>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button disabled={saving} onClick={() => skip(current)}
              style={{ padding: '5px 12px', fontSize: 12, borderRadius: 6, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
              Not sure — skip for now
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
