import { NextRequest, NextResponse } from 'next/server'
import { getEmailIngestConfig, setEmailIngestConfig, clearEmailIngestConfig } from '@/lib/settings'
import { testMailboxConnection } from '@/lib/mail-ingest'
import { auditorBlocked } from '@/lib/auth-guard'

export const dynamic = 'force-dynamic'

function maskedView(config: ReturnType<typeof getEmailIngestConfig>) {
  if (!config) return { configured: false }
  return {
    configured: true,
    host: config.host,
    port: config.port,
    secure: config.secure,
    user: config.user,
    folder: config.folder || 'INBOX',
  }
}

export async function GET() {
  return NextResponse.json(maskedView(getEmailIngestConfig()))
}

export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock

  const body = await req.json().catch(() => ({}))
  const { host, port, secure, user, password, folder } = body ?? {}

  if (!host || !user || !password) {
    return NextResponse.json({ error: 'Host, username, and password are required' }, { status: 400 })
  }
  const parsedPort = Number(port) || 993

  const config = {
    host: String(host).trim(),
    port: parsedPort,
    secure: secure !== false,
    user: String(user).trim(),
    password: String(password),
    folder: folder ? String(folder).trim() : 'INBOX',
  }

  try {
    await testMailboxConnection(config)
  } catch (err: any) {
    return NextResponse.json({ error: `Could not connect: ${err.message ?? 'check host/credentials'}` }, { status: 400 })
  }

  setEmailIngestConfig(config)
  return NextResponse.json(maskedView(config))
}

export async function DELETE() {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  clearEmailIngestConfig()
  return NextResponse.json({ configured: false })
}
