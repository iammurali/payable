import { NextResponse } from 'next/server'
import { getDefaultOrg } from '@/lib/org'
import { detectAnomalies } from '@/lib/anomalies'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const anomalies = await detectAnomalies(org.id)
    return NextResponse.json({ anomalies })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
