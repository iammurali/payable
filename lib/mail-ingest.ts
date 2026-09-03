import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { getEmailIngestConfig } from './settings'
import { getDefaultOrg, getDefaultUser } from './org'
import { ingestBillFile, isSupportedBillType } from './ingest-bill'

export class EmailIngestNotConfiguredError extends Error {}

export interface MailCheckResult {
  checked: number
  ingested: number
  errors: string[]
}

// Polls the configured mailbox for unread messages, pulls out any PDF/image
// attachments, and drops each one into the Bill Queue exactly like a manual
// upload would — same "Pending AI" starting state. Every inspected message is
// flagged Seen afterward (whether or not it had a usable attachment) so a
// repeat "Check now" never re-ingests the same email twice.
export async function checkMailboxForBills(): Promise<MailCheckResult> {
  const config = getEmailIngestConfig()
  if (!config) throw new EmailIngestNotConfiguredError('Email ingestion is not configured')

  const org = await getDefaultOrg()
  const user = await getDefaultUser()
  if (!org) throw new Error('No org configured')

  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    logger: false,
  })

  const result: MailCheckResult = { checked: 0, ingested: 0, errors: [] }

  await client.connect()
  try {
    const lock = await client.getMailboxLock(config.folder || 'INBOX')
    try {
      for await (const msg of client.fetch({ seen: false }, { source: true, uid: true })) {
        result.checked++
        let subject = 'message'
        try {
          if (!msg.source) throw new Error('Message had no source available')
          const parsed = await simpleParser(msg.source)
          subject = parsed.subject ?? subject
          for (const att of parsed.attachments) {
            if (!isSupportedBillType(att.contentType)) continue
            await ingestBillFile({
              orgId: org.id,
              userId: user?.id ?? null,
              buffer: att.content,
              filename: att.filename || `email-attachment-${Date.now()}.${att.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`,
              mimeType: att.contentType,
            })
            result.ingested++
          }
        } catch (err: any) {
          result.errors.push(`${subject}: ${err.message ?? 'failed to process'}`)
        }
        await client.messageFlagsAdd(msg.uid, ['\\Seen'], { uid: true })
      }
    } finally {
      lock.release()
    }
  } finally {
    await client.logout().catch(() => {})
  }

  return result
}

// Connection check only — used by the settings form to validate credentials
// before saving, without touching any messages.
export async function testMailboxConnection(config: {
  host: string
  port: number
  secure: boolean
  user: string
  password: string
}): Promise<void> {
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    logger: false,
  })
  await client.connect()
  await client.logout().catch(() => {})
}
