export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { getViewerRole } from '@/lib/settings'
import { formatDate } from '@/lib/format'

const KIND_COLOR: Record<string, string> = {
  invoice: 'var(--brand)',
  payment: 'var(--success-text)',
  transaction: 'var(--purple-text)',
  vendor: 'var(--warning-text)',
  dashboard_card: 'var(--text-muted)',
}

export default async function AuditTrailPage() {
  const org = await getDefaultOrg()
  if (!org) redirect('/onboarding')

  const events = await prisma.auditEvent.findMany({
    where: { orgId: org.id },
    include: { actor: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  })

  const viewerRole = getViewerRole()

  return (
    <div style={{ padding: 24 }}>
      <div style={{ marginBottom: 20, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Audit Trail</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '4px 0 0' }}>
            Every recorded change in this workspace, most recent first — the same log an auditor would review.
          </p>
        </div>
        {viewerRole === 'auditor' && (
          <span
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 99,
              background: 'var(--warning-bg)', border: '1px solid var(--warning-border)', color: 'var(--warning-text)',
              fontSize: 11.5, fontWeight: 600, flexShrink: 0,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--warning-text)' }} />
            Read-only mode
          </span>
        )}
      </div>

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div className="table-scroll">
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                {['When', 'Actor', 'Kind', 'Event'].map((h) => (
                  <th key={h} style={{ padding: '8px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                    Nothing recorded yet.
                  </td>
                </tr>
              )}
              {events.map((e) => (
                <tr key={e.id.toString()} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '10px 16px', fontSize: 12, color: 'var(--text-mid)', whiteSpace: 'nowrap', fontFamily: "'IBM Plex Mono', monospace" }}>
                    {formatDate(e.createdAt)}
                  </td>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)', whiteSpace: 'nowrap' }}>
                    {e.actor?.name ?? '—'}
                  </td>
                  <td style={{ padding: '10px 16px', whiteSpace: 'nowrap' }}>
                    <span
                      style={{
                        fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
                        background: 'var(--surface2)', color: KIND_COLOR[e.kind] ?? 'var(--text-mid)',
                      }}
                    >
                      {e.kind}
                    </span>
                  </td>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text)' }}>{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
