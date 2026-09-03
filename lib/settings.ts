import fs from 'fs'
import path from 'path'
import { dataDir } from './paths'

// Local, user-editable overrides for secrets/config that shouldn't require a
// rebuild or restart to change — currently just the Gemini API key. Stored as
// JSON in the same writable data dir as uploads (PAYABLE_DATA_DIR in the
// packaged desktop app, public/ in local dev). A settings.json value always
// wins over the environment, so the Settings panel can override a baked-in
// .env key too.
export type ViewerRole = 'owner' | 'accountant' | 'auditor'

export interface EmailIngestConfig {
  host: string
  port: number
  secure: boolean
  user: string
  password: string
  folder?: string
}

interface StoredSettings {
  geminiApiKey?: string
  viewerRole?: ViewerRole
  emailIngest?: EmailIngestConfig
}

function settingsPath(): string {
  return path.join(dataDir(), 'settings.json')
}

function readSettings(): StoredSettings {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
  } catch {
    return {}
  }
}

function writeSettings(settings: StoredSettings): void {
  const dir = dataDir()
  fs.mkdirSync(dir, { recursive: true })
  // Not world-readable — this file holds a plaintext API key.
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 })
}

export function getGeminiApiKey(): string | null {
  const fromFile = readSettings().geminiApiKey?.trim()
  if (fromFile) return fromFile
  return process.env.GEMINI_API_KEY?.trim() || null
}

export type GeminiKeySource = 'settings' | 'env' | 'none'

export function getGeminiKeySource(): GeminiKeySource {
  if (readSettings().geminiApiKey?.trim()) return 'settings'
  if (process.env.GEMINI_API_KEY?.trim()) return 'env'
  return 'none'
}

export function setGeminiApiKey(key: string): void {
  const trimmed = key.trim()
  if (!trimmed) throw new Error('API key cannot be empty')
  writeSettings({ ...readSettings(), geminiApiKey: trimmed })
}

// Removes the settings.json override so resolution falls back to env (if any).
export function clearGeminiApiKey(): void {
  const settings = readSettings()
  delete settings.geminiApiKey
  writeSettings(settings)
}

// Which role this installed copy is currently being used as. Not a login —
// Payable has one local database per install, so this is "how is whoever's at
// this machine using it right now" rather than a per-person identity. Defaults
// to 'owner' (full read/write) so existing installs are unaffected.
export function getViewerRole(): ViewerRole {
  return readSettings().viewerRole ?? 'owner'
}

export function setViewerRole(role: ViewerRole): void {
  writeSettings({ ...readSettings(), viewerRole: role })
}

// A dedicated mailbox (e.g. a Gmail account with an app password) that this
// install polls for vendor bills forwarded as email attachments — the cheaper
// stepping stone before a WhatsApp-based ingestion channel. Same
// local-file-only storage model as the Gemini key: never sent anywhere except
// directly to the mail server the user configured.
export function getEmailIngestConfig(): EmailIngestConfig | null {
  return readSettings().emailIngest ?? null
}

export function setEmailIngestConfig(config: EmailIngestConfig): void {
  writeSettings({ ...readSettings(), emailIngest: config })
}

export function clearEmailIngestConfig(): void {
  const settings = readSettings()
  delete settings.emailIngest
  writeSettings(settings)
}

// Last 4 characters only — safe to send to the client for a "is this the key
// I think it is" check without ever exposing the full secret.
export function maskKey(key: string): string {
  return key.length <= 4 ? '••••' : '••••' + key.slice(-4)
}
