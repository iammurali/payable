'use client'

import { useRef, useState } from 'react'

export function StatementUploadForm({ compact = false }: { compact?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(!compact)

  function onSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null
    setFile(f)
    setError(null)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/statements', { method: 'POST', body: fd, redirect: 'manual' })
      if (res.type === 'opaqueredirect' || res.status === 302 || res.ok) {
        const data = await res.json().catch(() => null)
        const params = data?.imported != null ? `?imported=${data.imported}&skipped=${data.skipped ?? 0}` : ''
        window.location.href = '/reconciliation' + params
      } else {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Upload failed')
      }
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  if (compact && !expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '7px 14px', background: 'var(--brand)', color: '#fff',
          border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5,
          whiteSpace: 'nowrap', flexShrink: 0,
        }}
      >
        <svg width="13" height="13" fill="none" viewBox="0 0 13 13">
          <path d="M6.5 1v8M3 4.5l3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M1 10h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        Upload Statement
      </button>
    )
  }

  return (
    <div style={{
      background: 'var(--surface)', borderRadius: 10, border: '1px solid var(--border)',
      padding: '14px 16px', minWidth: compact ? 280 : undefined,
      boxShadow: compact ? '0 4px 12px rgba(0,0,0,.1)' : '0 1px 2px rgba(0,0,0,.08)',
    }}>
      {compact && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Upload Bank Statement</span>
          <button onClick={() => { setExpanded(false); setFile(null); setError(null) }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18, lineHeight: 1 }}>
            ×
          </button>
        </div>
      )}
      {!compact && (
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Upload Bank Statement</div>
      )}

      <form onSubmit={onSubmit}>
        <div
          onClick={() => fileRef.current?.click()}
          style={{
            border: `2px dashed ${file ? 'var(--brand)' : 'var(--border)'}`,
            borderRadius: 8, padding: '14px 12px', textAlign: 'center', cursor: 'pointer',
            background: file ? 'var(--brand-tint)' : 'var(--surface2)', marginBottom: 10,
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 500, color: file ? 'var(--brand)' : 'var(--text)' }}>
            {file ? file.name : 'Click to select file'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>XLSX · CSV</div>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={onSelect} />
        </div>

        {error && (
          <div style={{ padding: '7px 10px', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 6, fontSize: 12, color: 'var(--danger-text)', marginBottom: 10 }}>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={!file || uploading}
          style={{
            width: '100%', padding: '8px 16px', background: 'var(--brand)', color: '#fff',
            border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5,
            opacity: !file || uploading ? 0.55 : 1,
          }}
        >
          {uploading ? 'Uploading…' : 'Upload & Reconcile'}
        </button>
      </form>
    </div>
  )
}
