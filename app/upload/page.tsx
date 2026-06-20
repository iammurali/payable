'use client'

import { useState, useRef } from 'react'
import Link from 'next/link'

type ExtractionResult = {
  id: string
  fields: {
    vendorName: string
    matchedVendorId: string | null
    matchedVendorName: string | null
    isNewVendor: boolean
    invoiceNumber: string
    invoiceDate: string
    dueDate: string
    subtotal: number
    tax: number
    total: number
    lineItems: Array<{ description: string; qty: number; amount: number }>
  }
  flags: { lowConfidenceDueDate?: boolean; lowConfidenceTax?: boolean }
  detectedBankAccount: { isNew: boolean; bankName: string; last4: string; ifsc: string } | null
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

export default function UploadPage() {
  const [step, setStep] = useState(1)
  const [scanning, setScanning] = useState(false)
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null)
  const [confirmedInvoiceId, setConfirmedInvoiceId] = useState<string | null>(null)
  const [addBankAccount, setAddBankAccount] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pasteMode, setPasteMode] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [fields, setFields] = useState<FieldState | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault()
    setScanning(true)

    await new Promise((r) => setTimeout(r, 1400))

    let res: Response
    if (pasteMode) {
      res = await fetch('/api/extractions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: pasteText }),
      })
    } else {
      const file = fileRef.current?.files?.[0]
      const fd = new FormData()
      if (file) fd.append('file', file)
      res = await fetch('/api/extractions', { method: 'POST', body: fd })
    }

    const data: ExtractionResult = await res.json()
    setExtraction(data)
    setFields({
      vendorName: data.fields.vendorName,
      invoiceNumber: data.fields.invoiceNumber,
      invoiceDate: data.fields.invoiceDate,
      dueDate: data.fields.dueDate,
      subtotal: String(data.fields.subtotal / 100),
      tax: String(data.fields.tax / 100),
      total: String(data.fields.total / 100),
    })
    setAddBankAccount(data.detectedBankAccount?.isNew ?? false)
    setScanning(false)
    setStep(2)
  }

  async function handleConfirm() {
    if (!extraction || !fields) return
    setConfirming(true)
    try {
      const res = await fetch(`/api/extractions/${extraction.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            ...fields,
            subtotal: Math.round(parseFloat(fields.subtotal) * 100),
            tax: Math.round(parseFloat(fields.tax) * 100),
            total: Math.round(parseFloat(fields.total) * 100),
            invoiceNumber: fields.invoiceNumber,
            invoiceDate: fields.invoiceDate,
            dueDate: fields.dueDate,
            vendorName: fields.vendorName,
          },
          addDetectedBankAccount: addBankAccount,
        }),
      })
      const data = await res.json()
      setConfirmedInvoiceId(data.invoiceId)
      setStep(3)
    } finally {
      setConfirming(false)
    }
  }

  const inputStyle = {
    width: '100%',
    padding: '7px 10px',
    border: '1px solid var(--border)',
    borderRadius: 7,
    fontSize: 13,
    color: 'var(--text)',
    background: 'var(--surface2)',
    outline: 'none',
  }

  const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })

  return (
    <div style={{ padding: '24px', maxWidth: 680 }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Upload Invoice</h1>
      </div>

      <div style={{ display: 'flex', gap: 0, marginBottom: 28 }}>
        {['Upload', 'Review', 'Done'].map((label, i) => {
          const stepNum = i + 1
          const active = step === stepNum
          const done = step > stepNum
          return (
            <div key={label} style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{
                  width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: done ? '#2a7a48' : active ? 'var(--brand)' : 'var(--border)',
                  color: done || active ? '#fff' : 'var(--text-muted)',
                  fontSize: 12, fontWeight: 700,
                }}>
                  {done ? '✓' : stepNum}
                </div>
                <span style={{ fontSize: 13, fontWeight: active ? 600 : 400, color: active ? 'var(--text)' : 'var(--text-muted)' }}>{label}</span>
              </div>
              {i < 2 && <div style={{ width: 40, height: 1, background: 'var(--border)', margin: '0 10px' }} />}
            </div>
          )
        })}
      </div>

      {step === 1 && (
        <form onSubmit={handleUpload}>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '24px' }}>
            <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
              <button
                type="button"
                onClick={() => setPasteMode(false)}
                style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid var(--border)', background: !pasteMode ? 'var(--brand)' : 'var(--surface)', color: !pasteMode ? '#fff' : 'var(--text-mid)', fontSize: 12.5, cursor: 'pointer', fontWeight: 500 }}
              >
                File upload
              </button>
              <button
                type="button"
                onClick={() => setPasteMode(true)}
                style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid var(--border)', background: pasteMode ? 'var(--brand)' : 'var(--surface)', color: pasteMode ? '#fff' : 'var(--text-mid)', fontSize: 12.5, cursor: 'pointer', fontWeight: 500 }}
              >
                Paste text
              </button>
            </div>

            {!pasteMode ? (
              <div
                onClick={() => fileRef.current?.click()}
                style={{
                  border: '2px dashed var(--border)', borderRadius: 10, padding: '48px 24px',
                  textAlign: 'center', cursor: 'pointer', background: 'var(--surface2)',
                }}
              >
                <svg width="32" height="32" fill="none" viewBox="0 0 32 32" style={{ margin: '0 auto 10px', color: 'var(--text-muted)' }}>
                  <path d="M16 4v16M8 12l8-8 8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <rect x="4" y="24" width="24" height="4" rx="2" fill="currentColor" opacity=".2" />
                </svg>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>Click to upload or drag and drop</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>PDF, PNG, JPG — invoice file</div>
                <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" style={{ display: 'none' }} />
              </div>
            ) : (
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste invoice text here…"
                style={{ width: '100%', height: 180, padding: '10px', border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, color: 'var(--text)', background: 'var(--surface2)', outline: 'none', resize: 'vertical' }}
              />
            )}

            <button
              type="submit"
              disabled={scanning}
              style={{ marginTop: 16, padding: '8px 20px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}
            >
              {scanning ? (
                <>
                  <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid rgba(255,255,255,.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                  Scanning invoice…
                </>
              ) : 'Scan invoice'}
            </button>
          </div>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </form>
      )}

      {step === 2 && extraction && fields && (
        <div>
          <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '20px 24px', marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 14 }}>Extracted fields — review and edit</div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Vendor', key: 'vendorName', type: 'text' },
                { label: 'Invoice #', key: 'invoiceNumber', type: 'text' },
                { label: 'Invoice Date', key: 'invoiceDate', type: 'date' },
                { label: 'Due Date', key: 'dueDate', type: 'date', lowConf: extraction.flags.lowConfidenceDueDate },
                { label: 'Subtotal (₹)', key: 'subtotal', type: 'number' },
                { label: 'Tax (₹)', key: 'tax', type: 'number', lowConf: extraction.flags.lowConfidenceTax },
                { label: 'Total (₹)', key: 'total', type: 'number' },
              ].map((f) => (
                <div key={f.key} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <label style={{ fontSize: 12.5, color: 'var(--text-muted)', width: 100, flexShrink: 0 }}>{f.label}</label>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <input
                      type={f.type}
                      value={fields[f.key as keyof FieldState]}
                      onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                      style={{
                        ...inputStyle,
                        borderColor: f.lowConf ? '#f5a623' : undefined,
                        background: f.lowConf ? '#fdf6ea' : 'var(--surface2)',
                        fontFamily: f.type === 'number' ? "'JetBrains Mono', monospace" : 'inherit',
                      }}
                    />
                    {f.lowConf && (
                      <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10.5, color: '#9a6212', fontWeight: 600 }}>LOW CONF</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {extraction.fields.lineItems.length > 0 && (
            <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 24px', marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Line items</div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Description', 'Qty', 'Amount'].map((h) => (
                      <th key={h} style={{ padding: '6px 8px', textAlign: 'left', fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border3)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {extraction.fields.lineItems.map((item, i) => (
                    <tr key={i}>
                      <td style={{ padding: '7px 8px', fontSize: 12.5, color: 'var(--text)' }}>{item.description}</td>
                      <td style={{ padding: '7px 8px', fontSize: 12.5, color: 'var(--text-mid)', fontFamily: "'JetBrains Mono', monospace" }}>{item.qty}</td>
                      <td style={{ padding: '7px 8px', fontSize: 12.5, fontFamily: "'JetBrains Mono', monospace", color: 'var(--text)' }}>{inr(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {extraction.detectedBankAccount?.isNew && (
            <div style={{ background: '#fdf2e3', border: '1px solid #f5deb3', borderRadius: 10, padding: '14px 16px', marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#9a6212', marginBottom: 6 }}>New bank account detected</div>
              <div style={{ fontSize: 12.5, color: '#9a6212' }}>
                {extraction.detectedBankAccount.bankName} ••••{extraction.detectedBankAccount.last4}
                {extraction.detectedBankAccount.ifsc ? ` · ${extraction.detectedBankAccount.ifsc}` : ''}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, cursor: 'pointer' }}>
                <input type="checkbox" checked={addBankAccount} onChange={(e) => setAddBankAccount(e.target.checked)} />
                <span style={{ fontSize: 12.5, color: '#9a6212', fontWeight: 500 }}>Add this account to the vendor</span>
              </label>
            </div>
          )}

          {extraction.fields.isNewVendor && (
            <div style={{ background: '#f1edfb', border: '1px solid #d4c6f5', borderRadius: 10, padding: '12px 16px', marginBottom: 14 }}>
              <div style={{ fontSize: 12.5, color: '#6b4bc4' }}>
                <strong>New vendor:</strong> &ldquo;{extraction.fields.vendorName}&rdquo; will be created.
              </div>
            </div>
          )}

          {extraction.fields.matchedVendorName && !extraction.fields.isNewVendor && (
            <div style={{ background: '#e9f6ee', border: '1px solid #c3e6d0', borderRadius: 10, padding: '12px 16px', marginBottom: 14 }}>
              <div style={{ fontSize: 12.5, color: '#2a7a48' }}>
                Matched to vendor: <strong>{extraction.fields.matchedVendorName}</strong>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              onClick={handleConfirm}
              disabled={confirming}
              style={{ padding: '8px 20px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
            >
              {confirming ? 'Saving…' : 'Confirm & create invoice'}
            </button>
            <button
              onClick={() => setStep(1)}
              style={{ padding: '8px 16px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface)', cursor: 'pointer', fontSize: 13, color: 'var(--text-mid)' }}
            >
              Back
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '48px 32px', textAlign: 'center' }}>
          <div style={{ width: 48, height: 48, borderRadius: '50%', background: '#e9f6ee', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
            <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
              <path d="M5 13l4 4L19 7" stroke="#2a7a48" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>Invoice created successfully</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20 }}>The invoice has been confirmed and added to your records.</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            {confirmedInvoiceId && (
              <Link href={`/invoices/${confirmedInvoiceId}`} style={{ padding: '8px 20px', background: 'var(--brand)', color: '#fff', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: 13 }}>
                View Invoice
              </Link>
            )}
            <Link href="/invoices" style={{ padding: '8px 16px', border: '1px solid var(--border)', borderRadius: 7, textDecoration: 'none', color: 'var(--text-mid)', fontSize: 13 }}>
              All Invoices
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
