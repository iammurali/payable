'use client'

import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'

export function BackupManager() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [restoreSummary, setRestoreSummary] = useState<any | null>(null)

  async function handleExport() {
    setIsExporting(true)
    setMessage(null)
    try {
      const response = await fetch('/api/backup/export')
      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || 'Failed to export backup')
      }

      const blob = await response.blob()
      const contentDisposition = response.headers.get('content-disposition')
      let filename = `payable-backup-${new Date().toISOString().split('T')[0]}.payable`
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^"]+)"?/)
        if (match && match[1]) filename = match[1]
      }

      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)

      setMessage({ type: 'success', text: `Backup file "${filename}" downloaded successfully!` })
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Export failed.' })
    } finally {
      setIsExporting(false)
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0])
      setShowConfirm(true)
      setMessage(null)
      setRestoreSummary(null)
    }
  }

  async function handleConfirmRestore() {
    if (!selectedFile) return
    setShowConfirm(false)
    setIsRestoring(true)
    setMessage(null)
    setRestoreSummary(null)

    try {
      const formData = new FormData()
      formData.append('file', selectedFile)

      const res = await fetch('/api/backup/import', {
        method: 'POST',
        body: formData,
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Restore failed')
      }

      setMessage({ type: 'success', text: `Successfully restored backup for "${data.orgName}"!` })
      setRestoreSummary(data.summary)
      setSelectedFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      
      // Refresh page data
      setTimeout(() => {
        router.refresh()
      }, 1500)
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Restore failed.' })
    } finally {
      setIsRestoring(false)
    }
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '24px 28px', marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--brand-tint)', color: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="18" height="18" fill="none" viewBox="0 0 18 18">
            <path d="M9 3v8M5.5 7.5L9 11l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M2.5 14.5h13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
        <div>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', margin: 0 }}>System Data & Backup</h2>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0 }}>Export or restore all Payable data in a single backup file.</p>
        </div>
      </div>

      {message && (
        <div
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: 12.5,
            fontWeight: 500,
            background: message.type === 'success' ? 'var(--success-bg, #e9f6ee)' : 'var(--danger-bg, #fcecec)',
            color: message.type === 'success' ? 'var(--success-text, #2a7a48)' : 'var(--danger-text, #b3322b)',
            border: `1px solid ${message.type === 'success' ? 'rgba(42,122,72,0.2)' : 'rgba(179,50,43,0.2)'}`,
          }}
        >
          {message.text}
        </div>
      )}

      {restoreSummary && (
        <div style={{ marginBottom: 16, padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border3)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>Restored Dataset Summary:</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, fontSize: 12, fontFamily: "'JetBrains Mono', monospace" }}>
            <div>Vendors: <strong>{restoreSummary.vendors}</strong></div>
            <div>Invoices: <strong>{restoreSummary.invoices}</strong></div>
            <div>Statements: <strong>{restoreSummary.bankStatements}</strong></div>
            <div>Transactions: <strong>{restoreSummary.bankTransactions}</strong></div>
            <div>Payments: <strong>{restoreSummary.payments}</strong></div>
            <div>Attachments: <strong>{restoreSummary.uploadFiles}</strong></div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'stretch' }}>
        {/* Export Card */}
        <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: 18, border: '1px solid var(--border3)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text)', marginBottom: 4 }}>
              Export Single Backup File
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4, margin: 0 }}>
              Package all vendors, invoices, bank transactions, uploaded PDFs/images, and system settings into a single <code style={{ fontFamily: 'monospace' }}>.payable</code> backup archive file.
            </p>
          </div>
          <div style={{ marginTop: 16 }}>
            <button
              onClick={handleExport}
              disabled={isExporting || isRestoring}
              style={{
                width: '100%',
                padding: '9px 16px',
                background: 'var(--brand)',
                color: '#fff',
                border: 'none',
                borderRadius: 7,
                fontWeight: 600,
                fontSize: 12.5,
                cursor: isExporting ? 'wait' : 'pointer',
                opacity: isExporting ? 0.7 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              {isExporting ? 'Generating Backup...' : 'Download Backup (.payable)'}
            </button>
          </div>
        </div>

        {/* Restore Card */}
        <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: 18, border: '1px solid var(--border3)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text)', marginBottom: 4 }}>
              Restore from Backup File
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4, margin: 0 }}>
              Import a <code style={{ fontFamily: 'monospace' }}>.payable</code> or <code style={{ fontFamily: 'monospace' }}>.zip</code> backup archive from another system to restore all data and attachments.
            </p>
          </div>
          <div style={{ marginTop: 16 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".payable,.zip"
              onChange={handleFileSelect}
              style={{ display: 'none' }}
              id="backup-file-input"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isExporting || isRestoring}
              style={{
                width: '100%',
                padding: '9px 16px',
                background: 'var(--surface)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: 7,
                fontWeight: 600,
                fontSize: 12.5,
                cursor: isRestoring ? 'wait' : 'pointer',
                opacity: isRestoring ? 0.7 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              {isRestoring ? 'Restoring Backup...' : 'Select Backup File to Restore'}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirm && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
          }}
        >
          <div
            style={{
              background: 'var(--surface)',
              borderRadius: 12,
              padding: 24,
              maxWidth: 440,
              width: '90%',
              boxShadow: '0 4px 20px rgba(0,0,0,0.2)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text)', marginBottom: 8 }}>
              Confirm Restore Backup
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: 16 }}>
              You are about to restore data from <strong>{selectedFile?.name}</strong>.
              <br />
              <br />
              <strong style={{ color: 'var(--danger-text, #b3322b)' }}>Warning:</strong> This will replace all existing vendors, invoices, bank statements, and uploaded files on this system with the backup contents.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setShowConfirm(false)
                  setSelectedFile(null)
                  if (fileInputRef.current) fileInputRef.current.value = ''
                }}
                style={{
                  padding: '8px 14px',
                  background: 'transparent',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--text)',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmRestore}
                style={{
                  padding: '8px 14px',
                  background: 'var(--danger-text, #b3322b)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Yes, Overwrite & Restore
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
