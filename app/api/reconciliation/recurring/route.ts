import { NextResponse } from 'next/server'
import { getDefaultOrg } from '@/lib/org'
import { detectRecurringPayees } from '@/lib/recurring'
import { labelFor } from '@/lib/categories'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const candidates = await detectRecurringPayees(org.id)
    return NextResponse.json({
      candidates: candidates.map((c) => ({ ...c, suggestedLabel: labelFor(c.suggestedCategory) })),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
