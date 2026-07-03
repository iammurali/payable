'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

type BankAccountForm = {
  bankName: string
  last4: string
  ifsc: string
  nickname: string
  isPrimary: boolean
}

export default function NewVendorPage() {
  const router = useRouter()
  const [submitting, setSubmitting] = useState(false)
  const [name, setName] = useState('')
  const [gstin, setGstin] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [accounts, setAccounts] = useState<BankAccountForm[]>([
    { bankName: '', last4: '', ifsc: '', nickname: '', isPrimary: true },
  ])

  function addAccount() {
    setAccounts([...accounts, { bankName: '', last4: '', ifsc: '', nickname: '', isPrimary: false }])
  }

  function removeAccount(idx: number) {
    setAccounts(accounts.filter((_, i) => i !== idx))
  }

  function updateAccount(idx: number, field: keyof BankAccountForm, value: string | boolean) {
    setAccounts(accounts.map((a, i) => (i === idx ? { ...a, [field]: value } : a)))
  }

  function setPrimary(idx: number) {
    setAccounts(accounts.map((a, i) => ({ ...a, isPrimary: i === idx })))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          gstin: gstin.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          accounts: accounts.filter((a) => a.bankName && a.last4),
        }),
      })
      const data = await res.json()
      if (data.id) {
        router.push(`/vendors/${data.id}`)
      }
    } finally {
      setSubmitting(false)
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

  const labelStyle = {
    fontSize: 12.5,
    color: 'var(--text-muted)',
    fontWeight: 500,
    display: 'block',
    marginBottom: 4,
  }

  return (
    <div style={{ padding: '24px', maxWidth: 640 }}>
      <div style={{ marginBottom: 20 }}>
        <Link href="/vendors" style={{ fontSize: 12.5, color: 'var(--text-muted)', textDecoration: 'none' }}>← Vendors</Link>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: '6px 0 0' }}>Add Vendor</h1>
      </div>

      <form onSubmit={handleSubmit}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '20px 24px', marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 14 }}>Vendor details</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={labelStyle}>Name <span style={{ color: 'var(--danger-text)' }}>*</span></label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} placeholder="e.g. Acme Packaging Pvt Ltd" />
            </div>
            <div>
              <label style={labelStyle}>GSTIN</label>
              <input type="text" value={gstin} onChange={(e) => setGstin(e.target.value)} style={{ ...inputStyle, fontFamily: "'JetBrains Mono', monospace" }} placeholder="27AABCA1234F1Z5" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>Email</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} placeholder="billing@vendor.com" />
              </div>
              <div>
                <label style={labelStyle}>Phone</label>
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={inputStyle} placeholder="+91-9999999999" />
              </div>
            </div>
          </div>
        </div>

        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '20px 24px', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Bank Accounts</div>
            <button type="button" onClick={addAccount} style={{ fontSize: 12.5, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 500 }}>+ Add account</button>
          </div>

          {accounts.map((acct, idx) => (
            <div key={idx} style={{ padding: '14px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border3)', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>Account {idx + 1}</span>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-mid)', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="primaryAccount"
                      checked={acct.isPrimary}
                      onChange={() => setPrimary(idx)}
                    />
                    Primary
                  </label>
                  {accounts.length > 1 && (
                    <button type="button" onClick={() => removeAccount(idx)} style={{ fontSize: 11.5, color: 'var(--danger-text)', background: 'none', border: 'none', cursor: 'pointer' }}>Remove</button>
                  )}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={labelStyle}>Bank Name</label>
                  <input type="text" value={acct.bankName} onChange={(e) => updateAccount(idx, 'bankName', e.target.value)} style={inputStyle} placeholder="HDFC Bank" />
                </div>
                <div>
                  <label style={labelStyle}>Last 4 digits</label>
                  <input type="text" value={acct.last4} onChange={(e) => updateAccount(idx, 'last4', e.target.value)} maxLength={4} style={{ ...inputStyle, fontFamily: "'JetBrains Mono', monospace" }} placeholder="4521" />
                </div>
                <div>
                  <label style={labelStyle}>IFSC</label>
                  <input type="text" value={acct.ifsc} onChange={(e) => updateAccount(idx, 'ifsc', e.target.value)} style={{ ...inputStyle, fontFamily: "'JetBrains Mono', monospace" }} placeholder="HDFC0001234" />
                </div>
                <div>
                  <label style={labelStyle}>Nickname</label>
                  <input type="text" value={acct.nickname} onChange={(e) => updateAccount(idx, 'nickname', e.target.value)} style={inputStyle} placeholder="Primary" />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            style={{
              padding: '8px 20px', background: 'var(--brand)', color: '#fff',
              border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 13,
              opacity: submitting || !name.trim() ? 0.7 : 1,
            }}
          >
            {submitting ? 'Saving…' : 'Add Vendor'}
          </button>
          <Link href="/vendors" style={{ padding: '8px 16px', border: '1px solid var(--border)', borderRadius: 7, fontSize: 13, color: 'var(--text-mid)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
            Cancel
          </Link>
        </div>
      </form>
    </div>
  )
}
