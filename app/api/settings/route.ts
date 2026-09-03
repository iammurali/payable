import { NextRequest, NextResponse } from 'next/server'
import { getGeminiApiKey, getGeminiKeySource, maskKey, setGeminiApiKey, clearGeminiApiKey } from '@/lib/settings'

export const dynamic = 'force-dynamic'

// Instance-level settings — not org-scoped, stored on disk (see lib/settings.ts)
// rather than the database, since they need to be readable before/without a DB
// connection and are really "how this install is configured" rather than data.
export async function GET() {
  const key = getGeminiApiKey()
  const source = getGeminiKeySource()
  return NextResponse.json({
    geminiConfigured: !!key,
    geminiSource: source,
    geminiMasked: key ? maskKey(key) : null,
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const key = typeof body?.geminiApiKey === 'string' ? body.geminiApiKey.trim() : ''
  if (!key) return NextResponse.json({ error: 'API key cannot be empty' }, { status: 400 })

  setGeminiApiKey(key)
  return NextResponse.json({ geminiConfigured: true, geminiSource: 'settings' as const, geminiMasked: maskKey(key) })
}

export async function DELETE() {
  clearGeminiApiKey()
  const key = getGeminiApiKey()
  return NextResponse.json({
    geminiConfigured: !!key,
    geminiSource: getGeminiKeySource(),
    geminiMasked: key ? maskKey(key) : null,
  })
}
