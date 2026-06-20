import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const acct = await prisma.companyBankAccount.findFirst({ where: { orgId: org.id } })
    if (!acct) return NextResponse.json({ error: 'No account' }, { status: 404 })

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        actorId: user?.id,
        kind: 'bank',
        entityType: 'bank_account',
        entityId: acct.id,
        message: `Full account number for ${acct.bankName} ••••${acct.last4} viewed`,
      },
    })

    return NextResponse.json({ number: `XXXX-XXXX-XXXX-${acct.last4}` })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
