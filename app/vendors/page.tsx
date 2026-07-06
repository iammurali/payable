export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { inr } from '@/lib/money'

async function getVendors() {
  const org = await getDefaultOrg()
  if (!org) return []

  const vendors = await prisma.vendor.findMany({
    where: { orgId: org.id },
    include: {
      bankAccounts: { where: { active: true } },
      invoices: true,
    },
  })

  const result = vendors.map((v) => {
    let outstanding = 0
    let openInvoiceCount = 0
    for (const inv of v.invoices) {
      if (!['paid', 'pending_review'].includes(inv.status)) {
        outstanding += Number(inv.total - inv.amountPaid)
        openInvoiceCount++
      }
    }
    return {
      id: v.id,
      name: v.name,
      gstin: v.gstin,
      accountCount: v.bankAccounts.length,
      outstanding,
      openInvoiceCount,
      active: v.active,
    }
  })

  return result.sort((a, b) => b.outstanding - a.outstanding)
}

export default async function VendorsPage() {
  if (!(await getDefaultOrg())) redirect('/onboarding')
  const vendors = await getVendors()

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', margin: 0 }}>Vendors</h1>
        <Link
          href="/vendors/new"
          style={{
            padding: '7px 14px', background: 'var(--brand)', color: '#fff',
            borderRadius: 7, fontWeight: 600, fontSize: 12.5, textDecoration: 'none',
          }}
        >
          + Add Vendor
        </Link>
      </div>

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--surface2)' }}>
              {['Vendor', 'GSTIN', 'Bank accounts', 'Outstanding', 'Open invoices', 'Status'].map((h) => (
                <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vendors.length === 0 && (
              <tr>
                <td colSpan={6} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  No vendors yet. <Link href="/vendors/new" style={{ color: 'var(--brand)' }}>Add one</Link>.
                </td>
              </tr>
            )}
            {vendors.map((v) => (
              <tr key={v.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                <td style={{ padding: '10px 16px' }}>
                  <Link href={`/vendors/${v.id}`} style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', textDecoration: 'none' }}>
                    {v.name}
                  </Link>
                </td>
                <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: 'var(--text-muted)' }}>
                  {v.gstin ?? '—'}
                </td>
                <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>
                  {v.accountCount} account{v.accountCount !== 1 ? 's' : ''}
                </td>
                <td style={{ padding: '10px 16px', fontFamily: "'JetBrains Mono', monospace", fontSize: 13, fontWeight: 700, color: v.outstanding > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                  {inr(v.outstanding)}
                </td>
                <td style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text-mid)' }}>
                  {v.openInvoiceCount}
                </td>
                <td style={{ padding: '10px 16px' }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    padding: '2px 8px', borderRadius: 99, fontSize: 11.5, fontWeight: 600,
                    background: v.active ? 'var(--chip-paid-bg)' : 'var(--chip-unpaid-bg)',
                    color: v.active ? 'var(--chip-paid-color)' : 'var(--chip-unpaid-color)',
                  }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: v.active ? 'var(--chip-paid-color)' : 'var(--chip-unpaid-dot)' }} />
                    {v.active ? 'Active' : 'Inactive'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
