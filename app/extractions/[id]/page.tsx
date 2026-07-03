'use client'

import { useState, useEffect, use } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

type Raw = {
  vendorName: string | null
  gstin: string | null
  invoiceNumber: string | null
  invoiceDate: string | null
  dueDate: string | null
  subtotal: number | null
  tax: number | null
  total: number | null
  lineItems: Array<{ description: string; qty: number | null; amount: number | null }>
  bankDetails: { bankName: string | null; last4: string | null; ifsc: string | null } | null
  flags: { lowConfidenceDueDate: boolean; lowConfidenceTax: boolean }
  detectedBankAccount: { isNew: boolean; bankName: string | null; last4: string | null; ifsc: string | null } | null
}

type Extraction = {
  id: string
  fileUrl: string | null
  fileType: string | null
  rawText: string | null
  status: string
  raw: Raw | null
  matchedVendor: { id: string; name: string } | null
  invoiceId: string | null
}

type FieldState = {
  vendorName: string
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  subtotal: string
  tax: string
  total: string
}

const inr = (paise: number | null) =>
  paise == null ? '—' : '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '7px 10px', border: '1px solid var(--border)',
  borderRadius: 7, fontSize: 13, color: 'var(--text)', background: 'var(--surface2)', outline: 'none',
}

export default function ExtractionReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()

  const [extraction, setExtraction] = useState<Extraction | null>(null)
  const [fields, setFields] = useState<FieldState | null>(null)
  const [addBankAccount, setAddBankAccount] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicateInvoiceId, setDuplicateInvoiceId] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/extractions/${id}`)
      .then(r => r.json())
      .then(data => {
        const ex: Extraction = data.extraction
        setExtraction(ex)
        const raw = ex.raw
        if (raw) {
          setFields({
            vendorName: raw.vendorName ?? '',
            invoiceNumber: raw.invoiceNumber ?? '',
            invoiceDate: raw.invoiceDate ?? '',
            dueDate: raw.dueDate ?? '',
            subtotal: raw.subtotal != null ? String(raw.subtotal / 100) : '',
            tax: raw.tax != null ? String(raw.tax / 100) : '',
            total: raw.total != null ? String(raw.total / 100) : '',
          })
          setAddBankAccount(raw.detectedBankAccount?.isNew ?? false)
        }
        setLoading(false)
      })
      .catch(() => { setError('Failed to load'); setLoading(false) })
  }, [id])

  async function handleConfirm() {
    if (!extraction || !fields) return
    setConfirming(true)
    setError(null)
    try {
      const res = await fetch(`/api/extractions/${id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            vendorName: fields.vendorName,
            invoiceNumber: fields.invoiceNumber,
            invoiceDate: fields.invoiceDate,
            dueDate: fields.dueDate,
            subtotal: Math.round(parseFloat(fields.subtotal) * 100) || 0,
            tax: Math.round(parseFloat(fields.tax) * 100) || 0,
            total: Math.round(parseFloat(fields.total) * 100) || 0,
          },
          addDetectedBankAccount: addBankAccount,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 409) {
          // Try to find the duplicate invoice to link to it
          setError(data.error ?? 'Duplicate invoice')
          const dup = await fetch(`/api/invoices?vendorId=${extraction?.matchedVendor?.id}&number=${encodeURIComponent(fields?.invoiceNumber ?? '')}`)
          if (dup.ok) {
            const dupData = await dup.json()
            if (dupData.invoices?.[0]?.id) setDuplicateInvoiceId(dupData.invoices[0].id)
          }
        } else {
          setError(data.error ?? 'Failed to confirm')
        }
        return
      }
      setDone(data.invoiceId)
    } catch { setError('Network error') }
    finally { setConfirming(false) }
  }

  if (loading) return <div style={{ padding: 32, fontSize: 13, color: 'var(--text-muted)' }}>Loading…</div>
  if (error && !extraction) return <div style={{ padding: 32, fontSize: 13, color: 'var(--danger-text)' }}>{error}</div>

  if (done) {
    return (
      <div style={{ padding: 32, maxWidth: 480 }}>
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '40px 32px', textAlign: 'center' }}>
          <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--success-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
            <svg width="22" height="22" fill="none" viewBox="0 0 24 24">
              <path d="M5 13l4 4L19 7" stroke="var(--success-text)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>Invoice created</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 20 }}>
            <Link href={`/invoices/${done}`} style={{ padding: '7px 18px', background: 'var(--brand)', color: '#fff', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: 13 }}>View invoice</Link>
            <Link href="/extractions" style={{ padding: '7px 14px', border: '1px solid var(--border)', borderRadius: 7, textDecoration: 'none', color: 'var(--text-mid)', fontSize: 13 }}>Back to queue</Link>
          </div>
        </div>
      </div>
    )
  }

  if (!extraction) return null

  const raw = extraction.raw
  const isReadonly = extraction.status === 'confirmed'

  return (
    <div style={{ padding: '24px', maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <Link href="/extractions" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>← Queue</Link>
        <span style={{ color: 'var(--border)' }}>/</span>
        <span style={{ fontSize: 13, color: 'var(--text)', fontWeight: 600 }}>Review bill</span>
        {isReadonly && (
          <span style={{ fontSize: 11, color: 'var(--ext-confirmed-color)', background: 'var(--ext-confirmed-bg)', padding: '2px 8px', borderRadius: 5, fontWeight: 600 }}>Confirmed</span>
        )}
      </div>

      {extraction.status === 'pending_ai' && (
        <div style={{ marginBottom: 18, padding: '12px 16px', background: 'var(--ext-pending-bg)', border: '1px solid var(--warning-border)', borderRadius: 9, fontSize: 13, color: 'var(--ext-pending-color)' }}>
          This bill hasn&apos;t been processed yet. Go back to the <Link href="/extractions" style={{ color: 'var(--ext-pending-color)', fontWeight: 600 }}>queue</Link> and select it to extract with AI first.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: extraction.fileUrl ? '1fr 1fr' : '1fr', gap: 16 }}>
        {/* Left: fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '20px 22px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 14 }}>
              {isReadonly ? 'Extracted fields' : 'Review and edit extracted fields'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {fields && ([
                { label: 'Vendor', key: 'vendorName', type: 'text' },
                { label: 'GSTIN', key: '_gstin', type: 'text', readonly: true, value: raw?.gstin ?? '—' },
                { label: 'Invoice #', key: 'invoiceNumber', type: 'text' },
                { label: 'Invoice Date', key: 'invoiceDate', type: 'date' },
                { label: 'Due Date', key: 'dueDate', type: 'date', lowConf: raw?.flags?.lowConfidenceDueDate },
                { label: 'Subtotal (₹)', key: 'subtotal', type: 'number' },
                { label: 'Tax (₹)', key: 'tax', type: 'number', lowConf: raw?.flags?.lowConfidenceTax },
                { label: 'Total (₹)', key: 'total', type: 'number' },
              ] as Array<{ label: string; key: string; type: string; lowConf?: boolean; readonly?: boolean; value?: string }>).map(f => (
                <div key={f.key} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)', width: 88, flexShrink: 0 }}>{f.label}</label>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <input
                      type={f.type}
                      readOnly={f.readonly || isReadonly}
                      value={f.readonly ? (f.value ?? '') : (fields[f.key as keyof FieldState] ?? '')}
                      onChange={(!f.readonly && !isReadonly) ? (e) => setFields({ ...fields, [f.key]: e.target.value }) : undefined}
                      style={{
                        ...inputStyle,
                        borderColor: f.lowConf ? 'var(--warning-text)' : undefined,
                        background: f.lowConf ? 'var(--warning-bg2)' : (f.readonly || isReadonly) ? 'var(--chip-unpaid-bg)' : 'var(--surface2)',
                        fontFamily: f.type === 'number' ? "'JetBrains Mono', monospace" : 'inherit',
                        color: (f.readonly || isReadonly) ? 'var(--text-muted)' : 'var(--text)',
                        paddingRight: f.lowConf ? 80 : undefined,
                      }}
                    />
                    {f.lowConf && (
                      <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: 'var(--warning-text)', fontWeight: 700, background: 'var(--warning-bg)', padding: '1px 5px', borderRadius: 4 }}>
                        LOW CONF
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {raw?.lineItems && raw.lineItems.length > 0 && (
            <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '16px 22px' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 10 }}>Line items</div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>{['Description', 'Qty', 'Amount'].map(h => (
                    <th key={h} style={{ padding: '5px 6px', textAlign: 'left', fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border3)' }}>{h}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {raw.lineItems.map((item, i) => (
                    <tr key={i}>
                      <td style={{ padding: '6px 6px', fontSize: 12 }}>{item.description}</td>
                      <td style={{ padding: '6px 6px', fontSize: 12, fontFamily: "'JetBrains Mono', monospace" }}>{item.qty ?? '—'}</td>
                      <td style={{ padding: '6px 6px', fontSize: 12, fontFamily: "'JetBrains Mono', monospace" }}>{inr(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {raw?.detectedBankAccount?.isNew && !isReadonly && (
            <div style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', borderRadius: 10, padding: '14px 16px' }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--warning-text)', marginBottom: 6 }}>New bank account detected</div>
              <div style={{ fontSize: 12, color: 'var(--warning-text)' }}>
                {raw.detectedBankAccount.bankName} ••••{raw.detectedBankAccount.last4}
                {raw.detectedBankAccount.ifsc ? ` · ${raw.detectedBankAccount.ifsc}` : ''}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, cursor: 'pointer' }}>
                <input type="checkbox" checked={addBankAccount} onChange={e => setAddBankAccount(e.target.checked)} />
                <span style={{ fontSize: 12, color: 'var(--warning-text)', fontWeight: 500 }}>Add this account to the vendor</span>
              </label>
            </div>
          )}

          {raw && !isReadonly && (
            <div style={{ padding: '12px 16px', background: extraction.matchedVendor ? 'var(--success-bg)' : 'var(--purple-bg)', border: `1px solid ${extraction.matchedVendor ? 'var(--success-text)' : 'var(--purple-text)'}`, borderRadius: 10 }}>
              <div style={{ fontSize: 12.5, color: extraction.matchedVendor ? 'var(--success-text)' : 'var(--purple-text)' }}>
                {extraction.matchedVendor
                  ? <>Matched vendor: <strong>{extraction.matchedVendor.name}</strong></>
                  : <><strong>New vendor:</strong> &ldquo;{raw.vendorName}&rdquo; will be created.</>
                }
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: '12px 14px', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 8 }}>
              <div style={{ fontSize: 12.5, color: 'var(--danger-text)', marginBottom: duplicateInvoiceId ? 10 : 0 }}>{error}</div>
              {duplicateInvoiceId && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link
                    href={`/invoices/${duplicateInvoiceId}`}
                    style={{ fontSize: 12.5, color: 'var(--danger-text)', fontWeight: 600, textDecoration: 'underline' }}
                  >
                    View existing invoice →
                  </Link>
                  <span style={{ color: 'var(--danger-border)' }}>·</span>
                  <button
                    onClick={async () => {
                      await fetch(`/api/invoices/${duplicateInvoiceId}`, { method: 'DELETE' })
                      setError(null)
                      setDuplicateInvoiceId(null)
                    }}
                    style={{ fontSize: 12.5, color: 'var(--danger-text)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, padding: 0, textDecoration: 'underline' }}
                  >
                    Delete existing &amp; save this one
                  </button>
                </div>
              )}
            </div>
          )}

          {!isReadonly && raw && (
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={handleConfirm}
                disabled={confirming}
                style={{ padding: '8px 20px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
              >
                {confirming ? 'Saving…' : 'Confirm & create invoice'}
              </button>
              <Link href="/extractions" style={{ padding: '8px 16px', border: '1px solid var(--border)', borderRadius: 7, textDecoration: 'none', color: 'var(--text-mid)', fontSize: 13, display: 'flex', alignItems: 'center' }}>
                Back
              </Link>
            </div>
          )}

          {isReadonly && extraction.invoiceId && (
            <Link href={`/invoices/${extraction.invoiceId}`} style={{ padding: '8px 18px', background: 'var(--brand)', color: '#fff', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: 13, display: 'inline-block' }}>
              View invoice →
            </Link>
          )}
        </div>

        {/* Right: file preview */}
        {extraction.fileUrl && (
          <div style={{ position: 'sticky', top: 16 }}>
            <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>Source document</span>
                <a href={extraction.fileUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: 'var(--brand)', textDecoration: 'none', fontWeight: 500 }}>Open ↗</a>
              </div>
              {extraction.fileType === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={extraction.fileUrl} alt="Invoice" style={{ width: '100%', display: 'block', maxHeight: 600, objectFit: 'contain', background: 'var(--app-bg)' }} />
              ) : (
                <iframe src={extraction.fileUrl} style={{ width: '100%', height: 560, border: 'none', display: 'block' }} title="Invoice PDF" />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
