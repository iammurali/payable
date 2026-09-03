'use client'

import { useEffect, useState } from 'react'

type SettingsState = {
  geminiConfigured: boolean
  geminiSource: 'settings' | 'env' | 'none'
  geminiMasked: string | null
}

const sourceLabel: Record<SettingsState['geminiSource'], string> = {
  settings: 'saved here',
  env: 'from server environment',
  none: 'not configured',
}

export function AISettingsForm() {
  const [state, setState] = useState<SettingsState | null>(null)
  const [input, setInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then(setState)
      .catch(() => setMessage({ type: 'error', text: 'Could not load settings.' }))
  }, [])

  async function handleSave() {
    const key = input.trim()
    if (!key) return
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiApiKey: key }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save key')
      setState(data)
      setInput('')
      setMessage({ type: 'success', text: 'API key saved — takes effect immediately, no restart needed.' })
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to save key.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleClear() {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings', { method: 'DELETE' })
      const data = await res.json()
      setState(data)
      setMessage({ type: 'success', text: 'Cleared the saved key.' })
    } catch {
      setMessage({ type: 'error', text: 'Failed to clear key.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>AI Settings</div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 14 }}>
        Gemini API key — powers bill extraction and bank transaction categorisation.
      </div>

      {state && (
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8,
            background: state.geminiConfigured ? 'var(--surface2)' : 'var(--warning-bg)',
            border: `1px solid ${state.geminiConfigured ? 'var(--border3)' : 'var(--warning-border)'}`,
            marginBottom: 12, fontSize: 12,
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: state.geminiConfigured ? '#1f8a5f' : 'var(--warning-text)' }} />
          <span style={{ color: state.geminiConfigured ? 'var(--text)' : 'var(--warning-text)' }}>
            {state.geminiConfigured
              ? `Configured (${sourceLabel[state.geminiSource]}) — ${state.geminiMasked}`
              : 'No API key configured — AI features are disabled'}
          </span>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input
          type="password"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Paste a Gemini API key…"
          autoComplete="off"
          style={{
            flex: 1, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 7,
            background: 'var(--surface2)', color: 'var(--text)', fontSize: 12.5, outline: 'none',
            fontFamily: "'IBM Plex Mono', monospace",
          }}
        />
        <button
          onClick={handleSave}
          disabled={saving || !input.trim()}
          style={{
            padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none',
            borderRadius: 7, fontWeight: 600, fontSize: 12.5,
            cursor: saving || !input.trim() ? 'default' : 'pointer',
            opacity: saving || !input.trim() ? 0.6 : 1,
          }}
        >
          Save
        </button>
      </div>

      {state?.geminiSource === 'settings' && (
        <button
          onClick={handleClear}
          disabled={saving}
          style={{
            background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11.5,
            cursor: saving ? 'default' : 'pointer', padding: 0, textDecoration: 'underline',
          }}
        >
          Clear saved key
        </button>
      )}

      {message && (
        <div style={{ marginTop: 10, fontSize: 12, color: message.type === 'success' ? '#1f8a5f' : 'var(--danger-text)' }}>
          {message.text}
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        Get a key from{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>
          Google AI Studio
        </a>
        . Stored locally on this device only — never sent anywhere except directly to Google's API.
      </div>
    </div>
  )
}
