'use client'

import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'

type SavedFile = { id: string; name: string; fileUrl: string; fileType: string }

export default function UploadPage() {
  const router = useRouter()
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  function addFiles(incoming: FileList | null) {
    if (!incoming) return
    const allowed = Array.from(incoming).filter(f =>
      ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    )
    setSelectedFiles(prev => {
      const names = new Set(prev.map(f => f.name))
      return [...prev, ...allowed.filter(f => !names.has(f.name))]
    })
    setUploadError(null)
  }

  function removeFile(name: string) {
    setSelectedFiles(prev => prev.filter(f => f.name !== name))
  }

  async function handleSubmit(extractNow: boolean) {
    if (!selectedFiles.length) return
    setUploading(true)
    setUploadError(null)

    try {
      const fd = new FormData()
      selectedFiles.forEach(f => fd.append('file', f))
      const res = await fetch('/api/extractions', { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) { setUploadError(data.error ?? 'Upload failed'); return }

      const saved: SavedFile[] = (data.saved ?? []).filter((r: any) => !r.error)
      if (!saved.length) { setUploadError('No files were saved.'); return }

      if (extractNow) {
        await fetch('/api/extractions/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: saved.map(s => s.id) }),
        })
      }

      router.push('/extractions')
    } catch {
      setUploadError('Network error. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div style={{ padding: '24px', maxWidth: 560 }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Upload Bills</h1>
        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          PDFs and images. Upload multiple at once.
        </p>
      </div>

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '24px' }}>
        {/* Drop zone */}
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files) }}
          onClick={() => fileRef.current?.click()}
          style={{
            border: `2px dashed ${selectedFiles.length ? 'var(--brand)' : 'var(--border)'}`,
            borderRadius: 10, padding: '36px 24px', textAlign: 'center', cursor: 'pointer',
            background: selectedFiles.length ? 'var(--brand-tint)' : 'var(--surface2)',
            transition: 'all 0.15s',
          }}
        >
          <svg width="30" height="30" fill="none" viewBox="0 0 30 30" style={{ margin: '0 auto 10px', color: selectedFiles.length ? 'var(--brand)' : 'var(--text-muted)' }}>
            <path d="M15 4v16M7 11l8-8 8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 24h22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".35" />
          </svg>
          <div style={{ fontSize: 13, fontWeight: 500, color: selectedFiles.length ? 'var(--brand)' : 'var(--text)' }}>
            {selectedFiles.length ? 'Drop more files or click to add' : 'Click to select or drag and drop'}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>PDF · PNG · JPG · WEBP</div>
          <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" multiple onChange={e => addFiles(e.target.files)} style={{ display: 'none' }} />
        </div>

        {/* File list */}
        {selectedFiles.length > 0 && (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {selectedFiles.map(f => (
              <div key={f.name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'var(--surface2)', borderRadius: 7 }}>
                <span style={{ fontSize: 9, background: f.type === 'application/pdf' ? 'var(--danger-bg)' : 'var(--ext-review-bg)', color: f.type === 'application/pdf' ? 'var(--danger-text)' : 'var(--ext-review-color)', padding: '2px 6px', borderRadius: 4, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', flexShrink: 0 }}>
                  {f.type === 'application/pdf' ? 'pdf' : 'img'}
                </span>
                <span style={{ flex: 1, fontSize: 12.5, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>{(f.size / 1024).toFixed(0)} KB</span>
                <button
                  type="button"
                  onClick={() => removeFile(f.name)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 16, lineHeight: 1, padding: '0 2px', flexShrink: 0 }}
                >×</button>
              </div>
            ))}
          </div>
        )}

        {uploadError && (
          <div style={{ marginTop: 12, padding: '10px 14px', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 8, fontSize: 12.5, color: 'var(--danger-text)' }}>
            {uploadError}
          </div>
        )}

        {/* Action buttons */}
        <div style={{ marginTop: 18, display: 'flex', gap: 8 }}>
          <button
            onClick={() => handleSubmit(true)}
            disabled={uploading || !selectedFiles.length}
            style={{
              flex: 1, padding: '9px 16px', background: 'var(--brand)', color: '#fff',
              border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              opacity: (uploading || !selectedFiles.length) ? 0.55 : 1,
            }}
          >
            {uploading ? (
              <>
                <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid rgba(255,255,255,.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                Working…
              </>
            ) : (
              <>
                <svg width="13" height="13" fill="none" viewBox="0 0 13 13">
                  <path d="M6.5 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10z" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M4 6.5l1.8 1.8 3.2-3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Save &amp; Extract with AI
              </>
            )}
          </button>

          <button
            onClick={() => handleSubmit(false)}
            disabled={uploading || !selectedFiles.length}
            style={{
              padding: '9px 16px', background: 'var(--surface)', color: 'var(--text)',
              border: '1px solid var(--border)', borderRadius: 7, cursor: 'pointer', fontWeight: 500, fontSize: 13,
              opacity: (uploading || !selectedFiles.length) ? 0.55 : 1,
              whiteSpace: 'nowrap',
            }}
          >
            Save only
          </button>
        </div>

        <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
          <strong>Save &amp; Extract</strong> runs AI immediately.&nbsp;
          <strong>Save only</strong> stores the bill — you can batch-extract later from the queue.
        </p>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
