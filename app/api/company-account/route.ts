import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const acct = await prisma.companyBankAccount.findFirst({
      where: { orgId: org.id },
    })
    if (!acct) return NextResponse.json({ error: 'No company account' }, { status: 404 })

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
          uploadedAt: stmt.uploadedAt.toISOString().split('T')[0],
          txnCount,
          matchedCount,
        }
      })
    )

    return NextResponse.json({
      bankName: `${acct.bankName} — ${acct.accountLabel ?? 'Account'}`,
      nickname: acct.nickname,
      last4: acct.last4,
      ifsc: acct.ifsc,
      balance: acct.balance ? Number(acct.balance) : null,
      balanceAsOf: acct.balanceAsOf?.toISOString() ?? null,
      statements: stmtsWithCounts,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
