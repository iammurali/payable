'use client'

import { useEffect, useState } from 'react'

type ViewerRole = 'owner' | 'accountant' | 'auditor'

const ROLE_INFO: Record<ViewerRole, { label: string; desc: string }> = {
  owner: { label: 'Owner', desc: 'Full access — everything can be edited.' },
  accountant: { label: 'Accountant', desc: 'Full access — same as Owner, for day-to-day bookkeeping.' },
  auditor: { label: 'Auditor', desc: 'Read-only — invoices, payments, and reconciliation are all locked.' },
}

export function WorkspaceModeForm() {
  const [role, setRole] = useState<ViewerRole | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/settings/role')
      .then((r) => r.json())
      .then((d) => setRole(d.viewerRole))
      .catch(() => setMessage('Could not load workspace mode.'))
  }, [])

  async function handleChange(next: ViewerRole) {
    if (next === role) return
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewerRole: next }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to switch mode')
      setRole(data.viewerRole)
      setMessage(
        next === 'auditor'
          ? 'Switched to read-only. Refresh open tabs to see it take effect.'
          : 'Switched to full access. Refresh open tabs to see it take effect.'
      )
    } catch (err: any) {
      setMessage(err.message || 'Failed to switch mode.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Workspace Mode</div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 14 }}>
        Controls whether this installed copy can make changes — useful when sharing a review copy with an auditor.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(Object.keys(ROLE_INFO) as ViewerRole[]).map((r) => (
          <label
            key={r}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 9, padding: '8px 10px', borderRadius: 8,
              border: `1px solid ${role === r ? 'var(--brand-border)' : 'var(--border3)'}`,
              background: role === r ? 'var(--brand-tint)' : 'transparent',
              cursor: saving ? 'default' : 'pointer',
            }}
          >
            <input
              type="radio"
              name="viewerRole"
              checked={role === r}
              disabled={saving || role === null}
              onChange={() => handleChange(r)}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{ROLE_INFO[r].label}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{ROLE_INFO[r].desc}</div>
            </div>
          </label>
        ))}
      </div>

      {message && (
        <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-mid)' }}>{message}</div>
      )}
    </div>
  )
}
