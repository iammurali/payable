'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { colorFor, labelFor } from '@/lib/categories'

type Item = {
  payeeId: string | null
  txnIds: string[]
  name: string
  sample: string
  txnCount: number
  total: number
  confidence: 'high' | 'medium' | 'low'
  reason: string
}
type Bucket = {
  category: string
  label: string
  payeeCount: number
  txnCount: number
  total: number
  confidence: 'high' | 'medium' | 'low'
  items: Item[]
}
type RuleItem = { txnId: string; date: string; name: string; sample: string; amount: number; currentCategory: string | null }
type RuleResult = {
  rule: { targetCategory: string; targetLabel: string; summary: string; direction: string; txnType: string | null; amountExact: number | null; amountMin: number | null; amountMax: number | null; descriptionContains: string[]; currentCategory: string | null }
  matchCount: number
  total: number
  items: RuleItem[]
}

const confStyle: Record<string, { bg: string; color: string }> = {
  high: { bg: '#e9f6ee', color: '#2a7a48' },
  medium: { bg: '#fdf2e3', color: '#9a6212' },
  low: { bg: '#f1f2f5', color: '#646b75' },
}

function itemKey(it: Item): string {
  return it.payeeId ?? it.txnIds[0]
}

export function AIAnalysePanel() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState<'group' | 'ai' | 'rule' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buckets, setBuckets] = useState<Bucket[] | null>(null)
  const [meta, setMeta] = useState<{ source: string; analysed: number; skipped: number } | null>(null)
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState<string | null>(null)
  const [doneCount, setDoneCount] = useState(0)
  const [guidance, setGuidance] = useState('')
  const [showGuide, setShowGuide] = useState(false)
  const [rulePrompt, setRulePrompt] = useState('')
  const [ruleResult, setRuleResult] = useState<RuleResult | null>(null)
  const [ruleExcluded, setRuleExcluded] = useState<Set<string>>(new Set())

  async function group(mode: 'keyword' | 'ai') {
    setOpen(true)
    setLoading(mode === 'ai' ? 'ai' : 'group')
    setError(null)
    if (mode === 'keyword') setBuckets(null)
    try {
      const res = await fetch('/api/reconciliation/ai-analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, ...(mode === 'ai' && guidance.trim() ? { guidance: guidance.trim() } : {}) }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Grouping failed')
      const data = await res.json()
      setBuckets(data.buckets)
      setMeta({ source: data.source, analysed: data.analysed, skipped: data.skipped ?? 0 })
      setExcluded(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Grouping failed')
    } finally {
      setLoading(null)
    }
  }

  async function applyRule() {
    if (!rulePrompt.trim()) return
    setOpen(true)
    setLoading('rule')
    setError(null)
    setRuleResult(null)
    try {
      const res = await fetch('/api/reconciliation/rule-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: rulePrompt.trim() }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Could not apply rule')
      const data: RuleResult = await res.json()
      setRuleResult(data)
      setRuleExcluded(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not apply rule')
    } finally {
      setLoading(null)
    }
  }

  async function confirmRule() {
    if (!ruleResult) return
    const txnIds = ruleResult.items.filter((it) => !ruleExcluded.has(it.txnId)).map((it) => it.txnId)
    if (txnIds.length === 0) return
    setConfirming('__rule__')
    setError(null)
    try {
      const res = await fetch('/api/reconciliation/bulk-categorise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: ruleResult.rule.targetCategory, txnIds }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Could not save')
      setDoneCount((n) => n + txnIds.length)
      setRuleResult(null)
      setRulePrompt('')
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setConfirming(null)
    }
  }

  async function confirmBucket(bucket: Bucket) {
    const included = bucket.items.filter((it) => !excluded.has(itemKey(it)))
    if (included.length === 0) return
    const payeeIds = included.map((it) => it.payeeId).filter((id): id is string => !!id)
    const txnIds = included.filter((it) => !it.payeeId).flatMap((it) => it.txnIds)
    setConfirming(bucket.category)
    setError(null)
    try {
      const res = await fetch('/api/reconciliation/bulk-categorise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: bucket.category, payeeIds, txnIds }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Could not save')
      setBuckets((bs) => (bs ? bs.filter((b) => b.category !== bucket.category) : bs))
      setDoneCount((n) => n + included.length)
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setConfirming(null)
    }
  }

  const btn = (bg: string, color: string): React.CSSProperties => ({
    padding: '7px 14px', background: bg, color, border: bg === 'var(--surface2)' ? '1px solid var(--border)' : 'none',
    borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5,
  })

  return (
    <div style={{ marginBottom: 20, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px 6px', flexWrap: 'wrap' }}>
        <div style={{ width: 30, height: 30, borderRadius: 8, background: 'var(--brand-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M8 1l1.6 3.6L13 6l-3.4 1.4L8 11 6.4 7.4 3 6l3.4-1.4L8 1z" fill="var(--brand)" />
            <circle cx="12.5" cy="11.5" r="1.4" fill="var(--brand)" opacity=".6" />
          </svg>
        </div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>Categorise in bulk</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Describe a rule, or group everything by category — then confirm many at once.
          </div>
        </div>
      </div>

      {/* Rule bar — describe a pattern to bulk-categorise */}
      <div style={{ padding: '4px 16px 10px' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            value={rulePrompt}
            onChange={(e) => setRulePrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') applyRule() }}
            placeholder="Describe a rule, e.g. “UPI payments of ₹40 are refunds”"
            style={{ flex: 1, minWidth: 240, padding: '8px 12px', fontSize: 12.5, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)' }}
          />
          <button onClick={applyRule} disabled={loading !== null || !rulePrompt.trim()} style={btn('var(--brand)', '#fff')}>
            {loading === 'rule' ? 'Finding…' : 'Find & apply'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>or</span>
          <button onClick={() => group('keyword')} disabled={loading !== null} style={btn('var(--surface2)', 'var(--text-mid)')}>
            {loading === 'group' ? 'Grouping…' : 'Group by category'}
          </button>
          <button onClick={() => group('ai')} disabled={loading !== null} style={btn('var(--surface2)', 'var(--text-mid)')}>
            {loading === 'ai' ? 'Analysing…' : 'Sharpen with AI'}
          </button>
          <button onClick={() => setShowGuide((s) => !s)} style={{ ...btn('transparent', guidance.trim() ? 'var(--brand)' : 'var(--text-muted)'), border: 'none', padding: '7px 6px' }}>
            {guidance.trim() ? '✏️ AI guidance on' : '+ AI guidance'}
          </button>
        </div>
        {showGuide && (
          <textarea
            value={guidance}
            onChange={(e) => setGuidance(e.target.value)}
            placeholder="Optional guidance for “Sharpen with AI”, e.g. “Payments to PICKMYAD are advertising.”"
            rows={2}
            style={{ width: '100%', marginTop: 8, padding: '8px 10px', fontSize: 12.5, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
          />
        )}
      </div>

      {open && (
        <div style={{ borderTop: '1px solid var(--border3)', padding: '12px 16px' }}>
          {loading && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '8px 0' }}>
              {loading === 'rule' ? 'Reading your rule and finding matches…' : loading === 'ai' ? 'Reading narrations with AI…' : 'Grouping by category…'}
            </div>
          )}
          {error && (
            <div style={{ fontSize: 12, color: 'var(--danger-text)', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 7, padding: '7px 10px', marginBottom: 10 }}>
              {error}
            </div>
          )}

          {/* Rule result */}
          {ruleResult && !loading && (
            <div style={{ marginBottom: 14, border: '1px solid var(--brand)', borderRadius: 10, overflow: 'hidden' }}>
              <div style={{ padding: '10px 14px', background: 'var(--brand-tint)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, color: 'var(--text)' }}>
                  Interpreted as: <strong style={{ fontWeight: 600 }}>{ruleResult.rule.summary || `mark matches as ${ruleResult.rule.targetLabel}`}</strong>
                </span>
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 12, color: 'var(--text-mid)' }}>
                  {ruleResult.matchCount} match{ruleResult.matchCount !== 1 ? 'es' : ''} · {inr(ruleResult.total)}
                </span>
                <button onClick={confirmRule} disabled={confirming === '__rule__' || ruleResult.items.length - ruleExcluded.size === 0} style={btn('#2a7a48', '#fff')}>
                  {confirming === '__rule__' ? 'Saving…' : `Mark ${ruleResult.items.length - ruleExcluded.size} as ${ruleResult.rule.targetLabel}`}
                </button>
              </div>
              {ruleResult.matchCount === 0 ? (
                <div style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>No pending transactions match that rule.</div>
              ) : (
                <div style={{ maxHeight: 260, overflowY: 'auto', padding: '4px 14px 8px' }}>
                  {ruleResult.items.map((it) => {
                    const on = !ruleExcluded.has(it.txnId)
                    return (
                      <label key={it.txnId} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, padding: '6px 0', cursor: 'pointer', opacity: on ? 1 : 0.45 }}>
                        <input type="checkbox" checked={on} onChange={() => setRuleExcluded((s) => { const n = new Set(s); n.has(it.txnId) ? n.delete(it.txnId) : n.add(it.txnId); return n })} style={{ marginTop: 3, flexShrink: 0 }} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{it.name.trim()}</span>
                            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{it.date}</span>
                            {it.currentCategory && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>now: {labelFor(it.currentCategory)}</span>}
                          </span>
                          <span style={{ display: 'block', fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.sample}</span>
                        </span>
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, fontWeight: 600, color: 'var(--text)', flexShrink: 0 }}>{inr(it.amount)}</span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Category buckets */}
          {buckets && !loading && (
            <>
              {meta && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 10 }}>
                  {meta.source === 'ai' ? 'AI-sharpened' : 'Grouped'} {meta.analysed} payee{meta.analysed !== 1 ? 's' : ''} by category
                  {doneCount > 0 ? ` · ${doneCount} confirmed` : ''}
                  {meta.source === 'keyword' && ' — confirm whole categories at once'}
                </div>
              )}
              {buckets.length === 0 && (
                <div style={{ fontSize: 12.5, color: '#2a7a48', padding: '8px 0' }}>Nothing left to categorise.</div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {buckets.map((b) => {
                  const meta2 = colorFor(b.category)
                  const cs = confStyle[b.confidence]
                  const isOpen = expanded.has(b.category)
                  const includedCount = b.items.filter((it) => !excluded.has(itemKey(it))).length
                  return (
                    <div key={b.category} style={{ border: '1px solid var(--border3)', borderRadius: 9, background: 'var(--surface2)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', flexWrap: 'wrap' }}>
                        <button onClick={() => setExpanded((s) => { const n = new Set(s); n.has(b.category) ? n.delete(b.category) : n.add(b.category); return n })} aria-label={isOpen ? 'Collapse' : 'Expand'}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2, display: 'flex' }}>
                          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                            <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: meta2.color, flexShrink: 0 }} />
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{b.label}</span>
                        {meta?.source === 'ai' && <span style={{ padding: '1px 7px', borderRadius: 99, fontSize: 10.5, fontWeight: 600, background: cs.bg, color: cs.color }}>{b.confidence}</span>}
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{includedCount} of {b.payeeCount} payees · {b.txnCount} txns</span>
                        <span style={{ flex: 1 }} />
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{inr(b.total)}</span>
                        <button onClick={() => confirmBucket(b)} disabled={confirming === b.category || includedCount === 0}
                          style={{ padding: '5px 12px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: includedCount === 0 ? 'not-allowed' : 'pointer', background: includedCount === 0 ? 'var(--border)' : '#e9f6ee', color: includedCount === 0 ? 'var(--text-muted)' : '#2a7a48' }}>
                          {confirming === b.category ? 'Saving…' : `Confirm ${includedCount}`}
                        </button>
                      </div>
                      {isOpen && (
                        <div style={{ borderTop: '1px solid var(--border3)', padding: '4px 12px 8px' }}>
                          {b.items.map((it) => {
                            const k = itemKey(it)
                            const on = !excluded.has(k)
                            return (
                              <label key={k} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, padding: '6px 0', cursor: 'pointer', opacity: on ? 1 : 0.45 }}>
                                <input type="checkbox" checked={on} onChange={() => setExcluded((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })} style={{ marginTop: 3, flexShrink: 0 }} />
                                <span style={{ flex: 1, minWidth: 0 }}>
                                  <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{it.name.trim()}</span>
                                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{it.txnCount} txn{it.txnCount !== 1 ? 's' : ''}</span>
                                    {it.reason && <span style={{ fontSize: 11, color: confStyle[it.confidence].color }}>{it.reason}</span>}
                                  </span>
                                  <span style={{ display: 'block', fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.sample}</span>
                                </span>
                                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, fontWeight: 600, color: 'var(--text)', flexShrink: 0 }}>{inr(it.total)}</span>
                              </label>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
