'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'

type Extraction = {
  id: string
  fileUrl: string | null
  fileType: string | null
  status: string
  createdAt: string
  invoiceId: string | null
  raw: Record<string, unknown> | null
  matchedVendor: { name: string } | null
}

const STATUS = {
  pending_ai:      { label: 'Pending AI',      color: 'var(--ext-pending-color)',   bg: 'var(--ext-pending-bg)',   dot: 'var(--ext-pending-dot)' },
  awaiting_review: { label: 'Ready to review', color: 'var(--ext-review-color)',    bg: 'var(--ext-review-bg)',    dot: 'var(--ext-review-dot)' },
  failed:          { label: 'AI failed',        color: 'var(--danger-text)',         bg: 'var(--danger-bg)',        dot: 'var(--danger-text)' },
  confirmed:       { label: 'Confirmed',        color: 'var(--ext-confirmed-color)', bg: 'var(--ext-confirmed-bg)', dot: 'var(--ext-confirmed-dot)' },
}

function vendorName(ex: Extraction) {
  if (ex.matchedVendor?.name) return ex.matchedVendor.name
  return (ex.raw?.vendorName as string) || null
}

function invoiceNum(ex: Extraction) {
  return (ex.raw?.invoiceNumber as string) || null
}

function FileIcon({ type }: { type: string | null }) {
  return (
    <div style={{ width: 32, height: 38, borderRadius: 4, border: '1px solid var(--border)', background: 'var(--surface2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <span style={{ fontSize: 8, fontWeight: 700, color: type === 'pdf' ? 'var(--danger-text)' : 'var(--ext-review-color)', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
        {type ?? 'file'}
      </span>
    </div>
  )
}

export default function ExtractionsPage() {
  const [extractions, setExtractions] = useState<Extraction[]>([])
  const [loading, setLoading] = useState(true)
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch('/api/extractions')
    const data = await res.json()
    setExtractions(data.extractions ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const pending = extractions.filter(e => e.status === 'pending_ai')

  async function deleteExtraction(id: string) {
    setDeleting(true)
    try {
      await fetch(`/api/extractions/${id}`, { method: 'DELETE' })
      setConfirmDelete(null)
      await load()
    } finally {
      setDeleting(false)
    }
  }

  async function processIds(ids: string[]) {
    setProcessingIds(prev => new Set([...prev, ...ids]))
    setErrors(prev => {
      const next = { ...prev }
      ids.forEach(id => delete next[id])
      return next
    })
    try {
      const res = await fetch('/api/extractions/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      const data = await res.json()
      const failed: Record<string, string> = {}
      for (const r of data.results ?? []) {
        if (r.error) failed[r.id] = r.error
      }
      if (Object.keys(failed).length) setErrors(prev => ({ ...prev, ...failed }))
      await load()
    } catch {
      const failed: Record<string, string> = {}
      ids.forEach(id => { failed[id] = 'Network error' })
      setErrors(prev => ({ ...prev, ...failed }))
    } finally {
      setProcessingIds(prev => {
        const next = new Set(prev)
        ids.forEach(id => next.delete(id))
        return next
      })
    }
  }

  return (
    <div style={{ padding: '24px', maxWidth: 860 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '0 0 4px' }}>Bill Queue</h1>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
            Upload bills, extract with AI, then review and confirm.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {pending.length > 0 && (
            <button
              onClick={() => processIds(pending.map(e => e.id))}
              disabled={processingIds.size > 0}
              style={{
                padding: '7px 14px', background: 'var(--ext-review-color)', color: '#fff',
                border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13,
                display: 'flex', alignItems: 'center', gap: 7,
                opacity: processingIds.size > 0 ? 0.7 : 1,
              }}
            >
              {processingIds.size > 0 ? (
                <>
                  <span style={{ display: 'inline-block', width: 12, height: 12, border: '2px solid rgba(255,255,255,.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                  Extracting…
                </>
              ) : (
                <>
                  <svg width="13" height="13" fill="none" viewBox="0 0 13 13">
                    <path d="M6.5 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10z" stroke="currentColor" strokeWidth="1.4" />
                    <path d="M4 6.5l1.8 1.8 3.2-3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Extract all pending ({pending.length})
                </>
              )}
            </button>
          )}
          <Link
            href="/upload"
            style={{ padding: '7px 14px', background: 'var(--brand)', color: '#fff', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: 13 }}
          >
            + Upload bills
          </Link>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading…</div>
      ) : extractions.length === 0 ? (
        <div style={{ background: 'var(--surface)', border: '2px dashed var(--border)', borderRadius: 12, padding: '56px', textAlign: 'center' }}>
          <svg width="32" height="32" fill="none" viewBox="0 0 32 32" style={{ margin: '0 auto 12px', color: 'var(--border)' }}>
            <path d="M7 5h12l6 6v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" stroke="currentColor" strokeWidth="1.8" />
            <path d="M19 5v6h6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          </svg>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>No bills yet</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 16 }}>Upload your first bill to get started.</div>
          <Link href="/upload" style={{ padding: '7px 18px', background: 'var(--brand)', color: '#fff', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: 13 }}>
            Upload bills
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {extractions.map(ex => {
            const s = STATUS[ex.status as keyof typeof STATUS] ?? { label: ex.status, color: 'var(--text-muted)', bg: 'var(--surface2)', dot: 'var(--border)' }
            const isProcessing = processingIds.has(ex.id)
            const err = errors[ex.id]
            const vendor = vendorName(ex)
            const invNum = invoiceNum(ex)

            return (
              <div
                key={ex.id}
                style={{
                  background: 'var(--surface)',
                  border: `1px solid ${ex.status === 'pending_ai' ? 'var(--border)' : 'var(--border3)'}`,
                  borderRadius: 10,
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  opacity: ex.status === 'confirmed' ? 0.7 : 1,
                }}
              >
                <FileIcon type={ex.fileType} />

                {/* Main info */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {vendor ?? <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Vendor not extracted yet</span>}
                    </span>
                    {invNum && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace", flexShrink: 0 }}>#{invNum}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: s.color, background: s.bg, padding: '2px 7px', borderRadius: 20 }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: s.dot, display: 'inline-block' }} />
                      {isProcessing ? 'Extracting…' : s.label}
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {new Date(ex.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {err && <span style={{ fontSize: 11.5, color: 'var(--danger-text)' }}>{err}</span>}
                  </div>
                </div>

                {/* Actions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {ex.fileUrl && (
                    <a
                      href={ex.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 12, color: 'var(--text-muted)', textDecoration: 'none', padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 6 }}
                    >
                      View file ↗
                    </a>
                  )}

                  {(ex.status === 'pending_ai' || ex.status === 'failed') && (
                    <button
                      onClick={() => processIds([ex.id])}
                      disabled={isProcessing || processingIds.size > 0}
                      style={{
                        padding: '5px 12px', background: isProcessing ? 'var(--surface2)' : 'var(--ext-review-bg)',
                        color: 'var(--ext-review-color)', border: '1px solid var(--brand-border)', borderRadius: 6,
                        cursor: 'pointer', fontWeight: 600, fontSize: 12.5,
                        display: 'flex', alignItems: 'center', gap: 6,
                        opacity: (isProcessing || (processingIds.size > 0 && !isProcessing)) ? 0.6 : 1,
                      }}
                    >
                      {isProcessing ? (
                        <>
                          <span style={{ display: 'inline-block', width: 10, height: 10, border: '1.5px solid var(--brand-border)', borderTopColor: 'var(--ext-review-color)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                          Extracting…
                        </>
                      ) : ex.status === 'failed' ? 'Retry AI' : 'Extract with AI'}
                    </button>
                  )}

                  {(ex.status === 'pending_ai' || ex.status === 'failed') && (
                    <Link
                      href={`/extractions/${ex.id}`}
                      style={{ padding: '5px 12px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: 12.5 }}
                    >
                      Enter manually
                    </Link>
                  )}

                  {ex.status === 'awaiting_review' && (
                    <Link
                      href={`/extractions/${ex.id}`}
                      style={{ padding: '5px 12px', background: 'var(--brand)', color: '#fff', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: 12.5 }}
                    >
                      Review →
                    </Link>
                  )}

                  {ex.status === 'confirmed' && ex.invoiceId && (
                    <Link
                      href={`/invoices/${ex.invoiceId}`}
                      style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none', padding: '5px 10px' }}
                    >
                      View invoice →
                    </Link>
                  )}

                  {ex.status !== 'confirmed' && (
                    confirmDelete === ex.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 12, color: 'var(--delete-color)' }}>Delete?</span>
                        <button
                          onClick={() => deleteExtraction(ex.id)}
                          disabled={deleting}
                          style={{ padding: '4px 10px', background: 'var(--delete-color)', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                        >
                          {deleting ? '…' : 'Yes'}
                        </button>
                        <button
                          onClick={() => setConfirmDelete(null)}
                          style={{ padding: '4px 8px', background: 'none', border: '1px solid var(--border)', borderRadius: 5, cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)' }}
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(ex.id)}
                        style={{ padding: '5px 10px', background: 'none', border: '1px solid var(--delete-border)', borderRadius: 6, cursor: 'pointer', fontSize: 12, color: 'var(--delete-color)' }}
                      >
                        Delete
                      </button>
                    )
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
