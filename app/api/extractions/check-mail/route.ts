import { NextResponse } from 'next/server'
import { checkMailboxForBills, EmailIngestNotConfiguredError } from '@/lib/mail-ingest'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST() {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock

  try {
    const result = await checkMailboxForBills()
    return NextResponse.json(result)
  } catch (e) {
    if (e instanceof EmailIngestNotConfiguredError) {
      return NextResponse.json({ error: e.message }, { status: 400 })
    }
    console.error('[check-mail]', e)
    return NextResponse.json({ error: (e as Error).message ?? 'Failed to check mailbox' }, { status: 500 })
  }
}
