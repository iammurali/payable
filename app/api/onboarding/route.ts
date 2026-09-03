import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { auditorBlocked } from '@/lib/auth-guard'

// First-run setup: create the org, the first user, and the company bank account
// the whole app hangs off. Refuses to run if an org already exists so it can't
// be used to silently create duplicates.
export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const existing = await prisma.org.findFirst()
    if (existing) return NextResponse.json({ error: 'Already set up' }, { status: 409 })

    const body = await req.json()
    const {
      orgName, userName, userEmail,
      bankName, accountLabel, last4, ifsc,
      openingBalance, balanceAsOf,
    } = body as Record<string, string>

    const orgNameT = orgName?.trim()
    const userNameT = userName?.trim()
    const userEmailT = userEmail?.trim().toLowerCase()
    const bankNameT = bankName?.trim()
    const last4T = last4?.trim()

    if (!orgNameT) return NextResponse.json({ error: 'Company name is required' }, { status: 400 })
    if (!userNameT || !userEmailT) return NextResponse.json({ error: 'Your name and email are required' }, { status: 400 })
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(userEmailT)) return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
    if (!bankNameT) return NextResponse.json({ error: 'Bank name is required' }, { status: 400 })
    if (!/^\d{4}$/.test(last4T ?? '')) return NextResponse.json({ error: 'Account last 4 digits must be 4 numbers' }, { status: 400 })

    // Opening balance is entered in rupees; the app stores paise.
    let balancePaise: bigint | null = null
    const bal = Number(openingBalance)
    if (openingBalance != null && openingBalance !== '' && Number.isFinite(bal)) {
      balancePaise = BigInt(Math.round(bal * 100))
    }
    const asOf = balanceAsOf ? new Date(balanceAsOf) : new Date()

    const org = await prisma.$transaction(async (tx) => {
      const org = await tx.org.create({ data: { name: orgNameT } })
      const user = await tx.appUser.create({
        data: { orgId: org.id, name: userNameT, email: userEmailT, role: 'finance_ops' },
      })
      await tx.companyBankAccount.create({
        data: {
          orgId: org.id,
          bankName: bankNameT,
          accountLabel: accountLabel?.trim() || null,
          last4: last4T!,
          ifsc: ifsc?.trim() || null,
          balance: balancePaise,
          balanceAsOf: balancePaise != null ? asOf : null,
        },
      })
      await tx.auditEvent.create({
        data: {
          orgId: org.id,
          actorId: user.id,
          kind: 'vendor',
          entityType: 'org',
          entityId: org.id,
          message: `${orgNameT} set up · ${bankNameT} account ••${last4T}`,
        },
      })
      return org
    })

    return NextResponse.json({ success: true, orgId: org.id })
  } catch (e) {
    // Unique email collision or similar
    if (e && typeof e === 'object' && 'code' in e && (e as { code: string }).code === 'P2002') {
      return NextResponse.json({ error: 'That email is already in use' }, { status: 400 })
    }
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
