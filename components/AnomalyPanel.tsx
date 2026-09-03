'use client'

import { useEffect, useState } from 'react'

type Anomaly = {
  id: string
  type: 'duplicate_payment' | 'vendor_spend_spike' | 'new_vendor_large_payment'
  severity: 'high' | 'medium'
  vendorId: string
  vendorName: string
  title: string
  detail: string
  amount: number
  date: string
}

function inr(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

export function AnomalyPanel() {
  const [anomalies, setAnomalies] = useState<Anomaly[] | null>(null)

  useEffect(() => {
    fetch('/api/finance/anomalies')
      .then((r) => r.json())
      .then((d) => setAnomalies(d.anomalies ?? []))
      .catch(() => setAnomalies([]))
  }, [])

  if (anomalies !== null && anomalies.length === 0) return null

  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden', marginBottom: 20 }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Worth a second look</span>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 8 }}>
          duplicate payments, unusual vendor spend, and large first-time payments
        </span>
      </div>
      {anomalies === null ? (
        <div style={{ padding: 20, fontSize: 12.5, color: 'var(--text-muted)' }}>Scanning payment history…</div>
      ) : (
        <div>
          {anomalies.map((a) => (
            <div
              key={a.id}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 20px',
                borderBottom: '1px solid var(--border3)',
              }}
            >
              <span
                style={{
                  width: 7, height: 7, borderRadius: '50%', marginTop: 5, flexShrink: 0,
                  background: a.severity === 'high' ? 'var(--danger-text)' : 'var(--warning-text)',
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{a.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{a.detail}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                  {inr(a.amount)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{a.date}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
