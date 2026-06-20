export const dynamic = 'force-dynamic'

import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'
import { formatDate } from '@/lib/format'
import Link from 'next/link'

async function getCompanyData() {
  const org = await getDefaultOrg()
  if (!org) return null

  const acct = await prisma.companyBankAccount.findFirst({ where: { orgId: org.id } })
  if (!acct) return null

  const statements = await prisma.bankStatement.findMany({
    where: { companyAcctId: acct.id },
    orderBy: { createdAt: 'desc' },
  })

  const stmtsWithCounts = await Promise.all(
    statements.map(async (stmt) => {
      const [txnCount, matchedCount] = await Promise.all([
        prisma.bankTransaction.count({ where: { statementId: stmt.id } }),
        prisma.bankTransaction.count({ where: { statementId: stmt.id, matchState: 'confirmed' } }),
      ])
      return {
        id: stmt.id,
        periodLabel: stmt.periodLabel,
        uploadedAt: stmt.uploadedAt,
        txnCount,
        matchedCount,
      }
    })
  )

  return { acct, statements: stmtsWithCounts }
}

export default async function CompanyPage() {
  const data = await getCompanyData()
  if (!data) return <div style={{ padding: 32 }}>No company account found.</div>

  const { acct, statements } = data

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Company Account</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 16, alignItems: 'start', marginBottom: 20 }}>
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '24px 28px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{acct.bankName}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                {acct.accountLabel} {acct.nickname ? `· ${acct.nickname}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: 'var(--text-mid)' }}>
              ••••&nbsp;{acct.last4}
            </div>
          </div>

          {acct.balance !== null && (
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>Current balance</div>
              <div style={{ fontSize: 32, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: 'var(--text)', letterSpacing: '-0.5px' }}>
                {inr(Number(acct.balance))}
              </div>
              {acct.balanceAsOf && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  As of {formatDate(acct.balanceAsOf)}
                </div>
              )}
            </div>
          )}

          {acct.ifsc && (
            <div style={{ marginTop: 16, fontSize: 12.5, color: 'var(--text-muted)' }}>
              IFSC: <span style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--text-mid)' }}>{acct.ifsc}</span>
            </div>
          )}
        </div>

        <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', padding: '18px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>Quick actions</div>
          <Link
            href="/company"
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 12px', borderRadius: 8, background: 'var(--surface2)',
              border: '1px solid var(--border3)', textDecoration: 'none',
              color: 'var(--text)', fontSize: 13, marginBottom: 8,
            }}
          >
            <svg width="15" height="15" fill="none" viewBox="0 0 15 15">
              <rect x="1" y="3" width="13" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
              <path d="M5 3V2a2 2 0 0 1 5 0v1" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            Upload bank statement
          </Link>
          <Link
            href="/reconciliation"
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 12px', borderRadius: 8, background: 'var(--surface2)',
              border: '1px solid var(--border3)', textDecoration: 'none',
              color: 'var(--text)', fontSize: 13,
            }}
          >
            <svg width="15" height="15" fill="none" viewBox="0 0 15 15">
              <path d="M3 8l3 3 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              <rect x="1" y="1" width="13" height="13" rx="2" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            Go to reconciliation
          </Link>
        </div>
      </div>

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Bank Statements</span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--surface2)' }}>
              {['Period', 'Uploaded', 'Transactions', 'Matched', 'Match rate'].map((h) => (
                <th key={h} style={{ padding: '8px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {statements.length === 0 && (
              <tr><td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>No statements yet.</td></tr>
            )}
            {statements.map((stmt) => {
              const rate = stmt.txnCount > 0 ? Math.round((stmt.matchedCount / stmt.txnCount) * 100) : 0
              return (
                <tr key={stmt.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '10px 16px', fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{stmt.periodLabel}</td>
                  <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>{formatDate(stmt.uploadedAt)}</td>
                  <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text-mid)' }}>{stmt.txnCount}</td>
                  <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: 'var(--text-mid)' }}>{stmt.matchedCount}</td>
                  <td style={{ padding: '10px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 80, height: 5, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', background: '#2a7a48', borderRadius: 99, width: `${rate}%` }} />
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-mid)', fontFamily: "'JetBrains Mono', monospace" }}>{rate}%</span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
