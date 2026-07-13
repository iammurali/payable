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

type Vendor = { id: string; name: string }

type FieldState = {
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

const emptyFields: FieldState = {
  invoiceNumber: '', invoiceDate: '', dueDate: '', subtotal: '', tax: '', total: '',
}

export default function ExtractionReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()

  const [extraction, setExtraction] = useState<Extraction | null>(null)
  const [fields, setFields] = useState<FieldState>(emptyFields)
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [vendorMode, setVendorMode] = useState<'existing' | 'new'>('new')
  const [selectedVendorId, setSelectedVendorId] = useState('')
  const [newVendorName, setNewVendorName] = useState('')
  const [addBankAccount, setAddBankAccount] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicateInvoiceId, setDuplicateInvoiceId] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch(`/api/extractions/${id}`).then(r => r.json()),
      fetch('/api/vendors').then(r => r.ok ? r.json() : { items: [] }).catch(() => ({ items: [] })),
    ])
      .then(([data, vData]) => {
        const ex: Extraction = data.extraction
        setExtraction(ex)
        setVendors((vData.items ?? []).map((v: { id: string; name: string }) => ({ id: v.id, name: v.name })))

        const raw = ex.raw
        setFields({
          invoiceNumber: raw?.invoiceNumber ?? '',
          invoiceDate: raw?.invoiceDate ?? '',
          dueDate: raw?.dueDate ?? '',
          subtotal: raw?.subtotal != null ? String(raw.subtotal / 100) : '',
          tax: raw?.tax != null ? String(raw.tax / 100) : '',
          total: raw?.total != null ? String(raw.total / 100) : '',
        })
        setAddBankAccount(raw?.detectedBankAccount?.isNew ?? false)

        // Default the vendor picker: auto-matched vendor if any, else offer to
        // create one from the extracted (suggested) name.
        if (ex.matchedVendor) {
          setVendorMode('existing')
          setSelectedVendorId(ex.matchedVendor.id)
        } else {
          setVendorMode('new')
          setNewVendorName(raw?.vendorName ?? '')
        }
        setLoading(false)
      })
      .catch(() => { setError('Failed to load'); setLoading(false) })
  }, [id])

  async function handleConfirm() {
    if (!extraction) return
    setConfirming(true)
    setError(null)
    try {
      const res = await fetch(`/api/extractions/${id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorId: vendorMode === 'existing' ? selectedVendorId : undefined,
          newVendorName: vendorMode === 'new' ? newVendorName : undefined,
          fields: {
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
          setError(data.error ?? 'Duplicate invoice')
          const vid = vendorMode === 'existing' ? selectedVendorId : extraction?.matchedVendor?.id
          if (vid) {
            const dup = await fetch(`/api/invoices?vendorId=${vid}&number=${encodeURIComponent(fields.invoiceNumber)}`)
            if (dup.ok) {
              const dupData = await dup.json()
              if (dupData.invoices?.[0]?.id) setDuplicateInvoiceId(dupData.invoices[0].id)
            }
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
  const notExtracted = extraction.status === 'pending_ai'
  const failed = extraction.status === 'failed'
  const manual = !raw && !isReadonly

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

      {(failed || notExtracted) && !isReadonly && (
        <div style={{ marginBottom: 18, padding: '12px 16px', background: failed ? 'var(--danger-bg)' : 'var(--ext-pending-bg)', border: `1px solid ${failed ? 'var(--danger-border)' : 'var(--warning-border)'}`, borderRadius: 9, fontSize: 13, color: failed ? 'var(--danger-text)' : 'var(--ext-pending-color)' }}>
          {failed
            ? <>AI couldn&apos;t read this bill. Enter the details manually below, or <Link href="/extractions" style={{ color: 'var(--danger-text)', fontWeight: 600 }}>go back</Link> and retry the AI.</>
            : <>Not extracted with AI yet. You can <Link href="/extractions" style={{ color: 'var(--ext-pending-color)', fontWeight: 600 }}>extract with AI</Link> from the queue, or fill in the details manually below.</>}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: extraction.fileUrl ? '1fr 1fr' : '1fr', gap: 16 }}>
        {/* Left: fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '20px 22px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 14 }}>
              {isReadonly ? 'Invoice details' : manual ? 'Enter invoice details' : 'Review and edit extracted fields'}
            </div>

            {/* Vendor picker */}
            <div style={{ marginBottom: 14 }}>
              <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Vendor</label>
              {isReadonly ? (
                <input readOnly value={extraction.matchedVendor?.name ?? ''} style={{ ...inputStyle, background: 'var(--chip-unpaid-bg)', color: 'var(--text-muted)' }} />
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <button onClick={() => setVendorMode('existing')}
                      style={{ flex: 1, padding: '6px 10px', fontSize: 12, fontWeight: 600, borderRadius: 7, cursor: 'pointer',
                        border: `1px solid ${vendorMode === 'existing' ? 'var(--brand)' : 'var(--border)'}`,
                        background: vendorMode === 'existing' ? 'var(--brand-tint)' : 'var(--surface2)',
                        color: vendorMode === 'existing' ? 'var(--brand)' : 'var(--text-mid)' }}>
                      Existing vendor
                    </button>
                    <button onClick={() => setVendorMode('new')}
                      style={{ flex: 1, padding: '6px 10px', fontSize: 12, fontWeight: 600, borderRadius: 7, cursor: 'pointer',
                        border: `1px solid ${vendorMode === 'new' ? 'var(--brand)' : 'var(--border)'}`,
                        background: vendorMode === 'new' ? 'var(--brand-tint)' : 'var(--surface2)',
                        color: vendorMode === 'new' ? 'var(--brand)' : 'var(--text-mid)' }}>
                      New vendor
                    </button>
                  </div>
                  {vendorMode === 'existing' ? (
                    <select value={selectedVendorId} onChange={e => setSelectedVendorId(e.target.value)} style={inputStyle}>
                      <option value="">Select a vendor…</option>
                      {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  ) : (
                    <input value={newVendorName} onChange={e => setNewVendorName(e.target.value)} placeholder="Vendor name" style={inputStyle} />
                  )}
                  {vendorMode === 'new' && raw?.vendorName && newVendorName === raw.vendorName && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                      Suggested from the bill. {vendors.some(v => v.name.toLowerCase() === raw.vendorName!.toLowerCase())
                        ? <>A vendor with this name already exists — <button onClick={() => { const m = vendors.find(v => v.name.toLowerCase() === raw.vendorName!.toLowerCase()); if (m) { setVendorMode('existing'); setSelectedVendorId(m.id) } }} style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', fontWeight: 600, padding: 0, fontSize: 11 }}>use it instead</button>.</>
                        : 'It will be created.'}
                    </div>
                  )}
                </>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {raw?.gstin && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)', width: 88, flexShrink: 0 }}>GSTIN</label>
                  <input readOnly value={raw.gstin} style={{ ...inputStyle, background: 'var(--chip-unpaid-bg)', color: 'var(--text-muted)' }} />
                </div>
              )}
              {([
                { label: 'Invoice #', key: 'invoiceNumber', type: 'text' },
                { label: 'Invoice Date', key: 'invoiceDate', type: 'date' },
                { label: 'Due Date', key: 'dueDate', type: 'date', lowConf: raw?.flags?.lowConfidenceDueDate },
                { label: 'Subtotal (₹)', key: 'subtotal', type: 'number' },
                { label: 'Tax (₹)', key: 'tax', type: 'number', lowConf: raw?.flags?.lowConfidenceTax },
                { label: 'Total (₹)', key: 'total', type: 'number' },
              ] as Array<{ label: string; key: keyof FieldState; type: string; lowConf?: boolean }>).map(f => (
                <div key={f.key} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)', width: 88, flexShrink: 0 }}>{f.label}</label>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <input
                      type={f.type}
                      readOnly={isReadonly}
                      value={fields[f.key] ?? ''}
                      onChange={!isReadonly ? (e) => setFields({ ...fields, [f.key]: e.target.value }) : undefined}
                      style={{
                        ...inputStyle,
                        borderColor: f.lowConf ? 'var(--warning-text)' : undefined,
                        background: f.lowConf ? 'var(--warning-bg2)' : isReadonly ? 'var(--chip-unpaid-bg)' : 'var(--surface2)',
                        fontFamily: f.type === 'number' ? "'JetBrains Mono', monospace" : 'inherit',
                        color: isReadonly ? 'var(--text-muted)' : 'var(--text)',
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

          {error && (
            <div style={{ padding: '12px 14px', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 8 }}>
              <div style={{ fontSize: 12.5, color: 'var(--danger-text)', marginBottom: duplicateInvoiceId ? 10 : 0 }}>{error}</div>
              {duplicateInvoiceId && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link href={`/invoices/${duplicateInvoiceId}`} style={{ fontSize: 12.5, color: 'var(--danger-text)', fontWeight: 600, textDecoration: 'underline' }}>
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

          {!isReadonly && (
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={handleConfirm} disabled={confirming}
                style={{ padding: '8px 20px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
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
