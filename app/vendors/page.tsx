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

// Money actually paid out per vendor: bank debits reach a vendor through their
// payee link; manual payments count only when not tied to a bank txn (else the
// same rupee would be summed twice).
const SPEND_FLOOR = 10_000 * 100 // paise

async function getVendorSpending() {
  const org = await getDefaultOrg()
  if (!org) return []

  const rows = await prisma.$queryRaw<{ id: string; name: string; total: bigint }[]>`
    SELECT v.id, v.name,
           (COALESCE(bank.total, 0) + COALESCE(manual.total, 0))::bigint AS total
    FROM vendor v
    LEFT JOIN (
      SELECT p.vendor_id, SUM(t.amount) AS total
      FROM bank_transaction t
      JOIN payee p ON p.id = t.payee_id
      WHERE t.org_id = ${org.id} AND t.direction = 'debit' AND p.vendor_id IS NOT NULL
      GROUP BY p.vendor_id
    ) bank ON bank.vendor_id = v.id
    LEFT JOIN (
      SELECT vendor_id, SUM(amount) AS total
      FROM payment
      WHERE org_id = ${org.id} AND txn_id IS NULL
      GROUP BY vendor_id
    ) manual ON manual.vendor_id = v.id
    WHERE v.org_id = ${org.id}
      AND COALESCE(bank.total, 0) + COALESCE(manual.total, 0) > ${SPEND_FLOOR}
    ORDER BY 3 DESC`

  return rows.map((r) => ({ id: r.id, name: r.name, total: Number(r.total) }))
}

function VendorSpendChart({ rows }: { rows: { id: string; name: string; total: number }[] }) {
  if (rows.length === 0) return null
  const max = rows[0].total
  const totalSpend = rows.reduce((s, r) => s + r.total, 0)
  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', marginBottom: 20, overflow: 'hidden' }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border3)' }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Where your money goes</div>
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
          Vendors paid more than ₹10,000 · {inr(totalSpend)} across {rows.length} vendor{rows.length !== 1 ? 's' : ''} · click a bar to open the vendor ledger
        </div>
      </div>
      <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((r) => (
          <Link key={r.id} href={`/vendors/${r.id}`}
            style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
            <span className="spend-name" style={{ width: 170, fontSize: 12, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right', flexShrink: 0 }}>
              {r.name}
            </span>
            <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{
                width: `${Math.max(1.5, (r.total / max) * 100)}%`, height: 16, borderRadius: 4,
                background: 'var(--brand)', opacity: 0.85, display: 'inline-block',
              }} />
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5, fontWeight: 600, color: 'var(--text-mid)', whiteSpace: 'nowrap' }}>
                {inr(r.total)}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}

export default async function VendorsPage() {
  if (!(await getDefaultOrg())) redirect('/onboarding')
  const [vendors, spending] = await Promise.all([getVendors(), getVendorSpending()])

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

      <VendorSpendChart rows={spending} />

      <div style={{ background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', boxShadow: '0 1px 2px rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div className="table-scroll">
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
    </div>
  )
}
