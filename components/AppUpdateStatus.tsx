'use client'

import { useEffect, useState } from 'react'

// Only meaningful inside the packaged Electron app — window.payableDesktop is
// undefined in the plain browser/web deployment, so this renders nothing there
// rather than showing update controls that could never do anything.
declare global {
  interface Window {
    payableDesktop?: {
      version: () => Promise<string>
      revealDataFolder: () => Promise<void>
      checkForUpdates: () => Promise<{ ok: boolean; reason?: string }>
    }
  }
}

export function AppUpdateStatus() {
  const [available, setAvailable] = useState(false)
  const [version, setVersion] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!window.payableDesktop) return
    setAvailable(true)
    window.payableDesktop.version().then(setVersion).catch(() => {})
  }, [])

  async function handleCheck() {
    if (!window.payableDesktop) return
    setBusy(true)
    setStatus(null)
    const res = await window.payableDesktop.checkForUpdates()
    setBusy(false)
    if (res.ok) {
      setStatus('Checking for updates — you’ll see a popup here if one is found and ready to install.')
    } else if (res.reason === 'dev-mode') {
      setStatus('Update checks are disabled in this dev build.')
    } else {
      setStatus('Could not start the update check — try again in a moment.')
    }
  }

  if (!available) return null

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>App Updates</div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 14 }}>
        Payable checks for updates automatically in the background. Version {version ?? '…'}
      </div>
      <button
        onClick={handleCheck}
        disabled={busy}
        style={{
          padding: '8px 16px', background: 'var(--surface2)', color: 'var(--text)', border: '1px solid var(--border)',
          borderRadius: 7, fontWeight: 600, fontSize: 12.5, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.7 : 1,
        }}
      >
        {busy ? 'Checking…' : 'Check for updates'}
      </button>
      {status && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-mid)' }}>{status}</div>}
    </div>
  )
}
