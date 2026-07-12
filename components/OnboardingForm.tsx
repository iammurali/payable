'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useRouter } from 'next/navigation'

type Fields = {
  orgName: string
  userName: string
  userEmail: string
  bankName: string
  accountLabel: string
  last4: string
  ifsc: string
  openingBalance: string
  balanceAsOf: string
}

const today = new Date().toISOString().split('T')[0]

export function OnboardingForm() {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { register, handleSubmit, setFocus } = useForm<Fields>({
    defaultValues: {
      orgName: '', userName: '', userEmail: '', bankName: '', accountLabel: 'Current Account',
      last4: '', ifsc: '', openingBalance: '', balanceAsOf: today,
    }
  })

  useEffect(() => { try { setFocus('orgName') } catch {} }, [setFocus])

  async function onSubmit(data: Fields) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Setup failed')
      router.push('/reconciliation')
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Setup failed')
      setSaving(false)
    }
  }

  const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-mid)', marginBottom: 5, display: 'block' }
  const input: React.CSSProperties = {
    width: '100%', padding: '9px 11px', fontSize: 13, borderRadius: 8,
    border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)', outline: 'none',
  }
  const hint: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }

  function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
      <div style={{ marginBottom: 22 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.4 }}>{title}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>{children}</div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100%', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '48px 20px', background: 'var(--app-bg)' }}>
      <div style={{ width: '100%', maxWidth: 620 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
          <div style={{ width: 30, height: 30, background: 'var(--brand)', borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: 15 }}>P</div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Set up Payable</h1>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 26px', lineHeight: 1.6 }}>
          A few details about your company and bank account. You&apos;ll upload your first statement right after.
        </p>

        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '22px 24px', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
          <Section title="Your company">
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={label}>Company name</label>
              <input style={input} {...register('orgName')} placeholder="e.g. Meridian Corp" />
            </div>
          </Section>

          <Section title="You">
            <div>
              <label style={label}>Your name</label>
              <input style={input} {...register('userName')} placeholder="e.g. Asha Rao" />
            </div>
            <div>
              <label style={label}>Your email</label>
              <input style={input} type="email" {...register('userEmail')} placeholder="you@company.in" />
              <div style={hint}>Shown as who recorded each action.</div>
            </div>
          </Section>

          <Section title="Company bank account">
            <div>
              <label style={label}>Bank name</label>
              <input style={input} {...register('bankName')} placeholder="e.g. Indian Bank" />
            </div>
            <div>
              <label style={label}>Account label <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span></label>
              <input style={input} {...register('accountLabel')} placeholder="Current Account" />
            </div>
            <div>
              <label style={label}>Account last 4 digits</label>
              <input style={input} {...register('last4')} onChange={(e) => { const v = e.currentTarget.value.replace(/\D/g, '').slice(0, 4); e.currentTarget.value = v }} placeholder="0011" inputMode="numeric" />
            </div>
            <div>
              <label style={label}>IFSC <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span></label>
              <input style={input} {...register('ifsc')} onChange={(e) => { e.currentTarget.value = e.currentTarget.value.toUpperCase() }} placeholder="IDIB000X123" />
            </div>
          </Section>

          <Section title="Opening balance (optional)">
            <div>
              <label style={label}>Current balance (₹)</label>
              <input style={input} {...register('openingBalance')} onChange={(e) => { const v = e.currentTarget.value.replace(/[^\d.]/g, ''); e.currentTarget.value = v }} placeholder="1222988" inputMode="decimal" />
              <div style={hint}>Powers the “Cash in bank” and realized-profit figures.</div>
            </div>
            <div>
              <label style={label}>As of date</label>
              <input style={input} type="date" {...register('balanceAsOf')} max={today} />
            </div>
          </Section>

          {error && (
            <div style={{ fontSize: 12.5, color: 'var(--danger-text)', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 8, padding: '9px 12px', marginBottom: 14 }}>
              {error}
            </div>
          )}

          <button onClick={handleSubmit(onSubmit)} disabled={saving}
            style={{ width: '100%', padding: '11px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 8, cursor: saving ? 'wait' : 'pointer', fontWeight: 600, fontSize: 13.5 }}>
            {saving ? 'Setting up…' : 'Create workspace & continue'}
          </button>
        </div>
      </div>
    </div>
  )
}
