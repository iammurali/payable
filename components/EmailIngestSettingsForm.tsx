'use client'

import { useEffect, useState } from 'react'

type State = {
  configured: boolean
  host?: string
  port?: number
  secure?: boolean
  user?: string
  folder?: string
}

const inputStyle: React.CSSProperties = {
  padding: '7px 10px', border: '1px solid var(--border)', borderRadius: 7,
  background: 'var(--surface2)', color: 'var(--text)', fontSize: 12.5, outline: 'none',
}

export function EmailIngestSettingsForm() {
  const [state, setState] = useState<State | null>(null)
  const [form, setForm] = useState({ host: '', port: '993', user: '', password: '', folder: 'INBOX' })
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    fetch('/api/settings/email')
      .then((r) => r.json())
      .then(setState)
      .catch(() => setMessage({ type: 'error', text: 'Could not load email settings.' }))
  }, [])

  async function handleSave() {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, port: Number(form.port) || 993, secure: true }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save')
      setState(data)
      setForm((f) => ({ ...f, password: '' }))
      setMessage({ type: 'success', text: 'Connected — Payable will pull bill attachments from this mailbox.' })
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to save.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleClear() {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings/email', { method: 'DELETE' })
      setState(await res.json())
      setMessage({ type: 'success', text: 'Disconnected.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleCheckNow() {
    setChecking(true)
    setMessage(null)
    try {
      const res = await fetch('/api/extractions/check-mail', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Check failed')
      setMessage({
        type: 'success',
        text: `Checked ${data.checked} message${data.checked !== 1 ? 's' : ''} — ${data.ingested} bill${data.ingested !== 1 ? 's' : ''} added to the Bill Queue.${data.errors?.length ? ` (${data.errors.length} skipped)` : ''}`,
      })
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to check mailbox.' })
    } finally {
      setChecking(false)
    }
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Email Bill Forwarding</div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 14 }}>
        Point Payable at a mailbox vendors email bills to — PDF/image attachments land in the Bill Queue automatically.
      </div>

      {state?.configured ? (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border3)', marginBottom: 12, fontSize: 12 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#1f8a5f', flexShrink: 0 }} />
            <span style={{ color: 'var(--text)' }}>
              Connected — {state.user} · {state.folder}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={handleCheckNow}
              disabled={checking}
              style={{ padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: checking ? 'default' : 'pointer', opacity: checking ? 0.6 : 1 }}
            >
              {checking ? 'Checking…' : 'Check for new bills'}
            </button>
            <button
              onClick={handleClear}
              disabled={saving}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11.5, cursor: saving ? 'default' : 'pointer', textDecoration: 'underline' }}
            >
              Disconnect
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
          <input style={inputStyle} placeholder="IMAP host, e.g. imap.gmail.com" value={form.host} onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))} />
          <input style={inputStyle} placeholder="Port (993)" value={form.port} onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))} />
          <input style={inputStyle} placeholder="Mailbox address" value={form.user} onChange={(e) => setForm((f) => ({ ...f, user: e.target.value }))} />
          <input style={inputStyle} type="password" autoComplete="off" placeholder="App password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          <input style={{ ...inputStyle, gridColumn: '1 / -1' }} placeholder="Folder to watch (default: INBOX)" value={form.folder} onChange={(e) => setForm((f) => ({ ...f, folder: e.target.value }))} />
          <button
            onClick={handleSave}
            disabled={saving || !form.host || !form.user || !form.password}
            style={{
              gridColumn: '1 / -1', padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none',
              borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: saving ? 'default' : 'pointer',
              opacity: saving || !form.host || !form.user || !form.password ? 0.6 : 1,
            }}
          >
            {saving ? 'Connecting…' : 'Connect mailbox'}
          </button>
        </div>
      )}

      {message && (
        <div style={{ marginTop: 10, fontSize: 12, color: message.type === 'success' ? '#1f8a5f' : 'var(--danger-text)' }}>
          {message.text}
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        For Gmail, use an{' '}
        <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>
          app password
        </a>
        , not your normal password. Credentials are stored locally on this device only. "Check for new bills" is manual for now — run it whenever you're expecting vendor emails.
      </div>
    </div>
  )
}
