import { GoogleGenerativeAI, type GenerativeModel, type GenerationConfig } from '@google/generative-ai'
import { getGeminiApiKey } from './settings'

// Categorisation runs many calls in parallel and flash-lite gets 503-throttled
// under load, so it tries progressively more-available models on overload.
const CATEGORISE_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash']

export function isOverloaded(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err)
  return m.includes('503') || m.includes('429') || m.includes('high demand') || m.includes('overloaded') || m.includes('quota')
}

export class AIUnavailableError extends Error {
  constructor() { super('The AI service is busy right now. Please try again in a minute.') }
}

// Thrown instead of letting the SDK fail obscurely when no key has been set
// yet (e.g. a fresh copy of the app handed to someone else) — callers can
// catch this and point the user at the Settings panel.
export class AINotConfiguredError extends Error {
  constructor() { super('No Gemini API key is configured. Add one in Company Account → AI Settings.') }
}

// Built fresh per call — cheap (no connection setup) — so a key saved in the
// Settings panel takes effect on the very next request, no server restart.
function getModel(modelName: string, generationConfig?: GenerationConfig): GenerativeModel {
  const key = getGeminiApiKey()
  if (!key) throw new AINotConfiguredError()
  return new GoogleGenerativeAI(key).getGenerativeModel({ model: modelName, generationConfig })
}

// Runs a prompt against the model chain with exponential backoff on overload.
async function generateWithFallback(prompt: string, config?: GenerationConfig): Promise<string> {
  let lastErr: unknown
  for (const name of CATEGORISE_MODELS) {
    const m = getModel(name, config)
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await m.generateContent(prompt)
        return res.response.text()
      } catch (e) {
        lastErr = e
        if (!isOverloaded(e)) throw e
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt))
      }
    }
  }
  throw lastErr
}

export interface ExtractionFields {
  vendorName: string | null
  gstin: string | null
  invoiceNumber: string | null
  invoiceDate: string | null   // ISO YYYY-MM-DD
  dueDate: string | null
  subtotal: number | null      // paise
  tax: number | null           // paise
  total: number | null         // paise
  lineItems: Array<{ description: string; qty: number | null; amount: number | null }>
  bankDetails: { bankName: string | null; last4: string | null; ifsc: string | null } | null
}

export interface ExtractionResult {
  fields: ExtractionFields
  flags: { lowConfidenceDueDate: boolean; lowConfidenceTax: boolean }
  rawResponse: string
}

const EXTRACTION_PROMPT = `You are an invoice data extraction assistant for an Indian accounts-payable system.
Extract the following fields from the invoice and return ONLY a valid JSON object with no markdown, no explanation.

Rules:
- All money amounts must be in PAISE (integer). Multiply rupee amounts by 100. Example: ₹1,250.50 → 125050
- Dates must be ISO format YYYY-MM-DD
- If a field is not found or unclear, use null
- gstin: Indian GST identification number (format: 15 alphanumeric chars)
- last4: last 4 digits of bank account number only
- Set lowConfidenceDueDate to true if due date is missing or inferred
- Set lowConfidenceTax to true if tax amount is missing or computed from total - subtotal

Return this exact JSON schema:
{
  "vendorName": string | null,
  "gstin": string | null,
  "invoiceNumber": string | null,
  "invoiceDate": string | null,
  "dueDate": string | null,
  "subtotal": number | null,
  "tax": number | null,
  "total": number | null,
  "lineItems": [{ "description": string, "qty": number | null, "amount": number | null }],
  "bankDetails": { "bankName": string | null, "last4": string | null, "ifsc": string | null } | null,
  "flags": { "lowConfidenceDueDate": boolean, "lowConfidenceTax": boolean }
}`

function parseGeminiJson(raw: string): ExtractionFields & { flags: ExtractionResult['flags'] } {
  // Strip markdown code fences if present
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  return JSON.parse(cleaned)
}

export async function extractFromPdfText(text: string): Promise<ExtractionResult> {
  const prompt = `${EXTRACTION_PROMPT}\n\nInvoice text:\n${text}`
  const result = await getModel('gemini-2.5-flash-lite').generateContent(prompt)
  const raw = result.response.text()
  const parsed = parseGeminiJson(raw)
  const { flags, ...fields } = parsed
  return { fields, flags, rawResponse: raw }
}

export async function extractFromImage(
  imageBuffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
): Promise<ExtractionResult> {
  const result = await getModel('gemini-2.5-flash-lite').generateContent([
    EXTRACTION_PROMPT,
    { inlineData: { data: imageBuffer.toString('base64'), mimeType } },
  ])
  const raw = result.response.text()
  const parsed = parseGeminiJson(raw)
  const { flags, ...fields } = parsed
  return { fields, flags, rawResponse: raw }
}

// ─── Batch transaction categorisation ────────────────────────────────────────

export interface TxnRow {
  ref: number          // stable index used to map the response back
  name: string         // payee / narration name
  amount: number       // paise
  hint: string | null  // keyword-based guess, if any
  sample: string       // sample narration
}

export interface CategoryVerdict {
  ref: number
  category: string
  confidence: 'high' | 'medium' | 'low'
  reason: string
}

const CATEGORY_GUIDE = `- vendor_payment: payment to a supplier/vendor for goods or services
- salary: employee salary or wages
- advertising: ad spend (Meta, Facebook, Google Ads)
- shipping: courier, logistics or delivery charges
- gateway_fee: payment-gateway fees (Razorpay, PayU, etc.)
- bank_charges: bank fees — NEFT/IMPS/RTGS charges, service charges, annual fees
- tax_payment: GST, TDS, TIN or income-tax payment
- refund: money refunded back to a customer
- internal_transfer: transfer between the company's own bank accounts (not an expense)
- other: none of the above`

function extractJsonArray(raw: string): unknown[] {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start === -1) return []
  const slice = end > start ? cleaned.slice(start, end + 1) : cleaned.slice(start)
  try {
    return JSON.parse(slice)
  } catch {
    // Truncated/partial array (e.g. token limit): salvage the complete objects.
    const objs: unknown[] = []
    for (const m of slice.matchAll(/\{[^{}]*\}/g)) {
      try { objs.push(JSON.parse(m[0])) } catch { /* skip partial */ }
    }
    return objs
  }
}

const VALID = new Set([
  'vendor_payment', 'salary', 'advertising', 'shipping', 'gateway_fee',
  'bank_charges', 'tax_payment', 'refund', 'internal_transfer', 'other',
])

async function categorizeChunk(rows: TxnRow[], guidance?: string): Promise<CategoryVerdict[]> {
  const lines = rows
    .map((r) => `${r.ref} | ${r.name} | ₹${Math.round(r.amount / 100)} | ${r.hint ?? '?'} | ${r.sample.replace(/\s+/g, ' ').slice(0, 80)}`)
    .join('\n')

  // The user's guidance is a hint from a human who knows their own payees; it
  // overrides the keyword guess but never the fixed category list.
  const guidanceBlock = guidance?.trim()
    ? `\nThe business owner added this guidance — follow it when it applies:\n"""${guidance.trim().slice(0, 800)}"""\n`
    : ''

  const prompt = `You categorise Indian company bank debits for an accounts-payable system.
Assign each row exactly one category from this list:
${CATEGORY_GUIDE}
${guidanceBlock}
The 4th column is a keyword guess — trust it only if it fits the narration.
Return ONLY a JSON array, one object per row, no markdown:
[{"i": <row number>, "category": "<key>", "confidence": "high"|"medium"|"low", "reason": "<max 8 words>"}]

Rows (number | payee | amount | keyword-guess | sample narration):
${lines}`

  const raw = await generateWithFallback(prompt, {
    responseMimeType: 'application/json',
    maxOutputTokens: 8192,
    temperature: 0,
  })
  const parsed = extractJsonArray(raw) as Array<Record<string, unknown>>
  const verdicts: CategoryVerdict[] = []
  for (const p of parsed) {
    const ref = Number(p.i)
    const category = String(p.category ?? '')
    if (!Number.isFinite(ref) || !VALID.has(category)) continue
    const confidence = p.confidence === 'high' || p.confidence === 'low' ? p.confidence : 'medium'
    verdicts.push({ ref, category, confidence, reason: String(p.reason ?? '').slice(0, 80) })
  }
  return verdicts
}

// Categorises many transactions in parallel chunks. A failed chunk is skipped
// rather than failing the whole batch, so partial results still come back.
export async function categorizeTransactions(rows: TxnRow[], guidance?: string): Promise<CategoryVerdict[]> {
  const CHUNK = 40
  const chunks: TxnRow[][] = []
  for (let i = 0; i < rows.length; i += CHUNK) chunks.push(rows.slice(i, i + CHUNK))

  const settled = await Promise.allSettled(chunks.map((c) => categorizeChunk(c, guidance)))
  const out: CategoryVerdict[] = []
  for (const s of settled) {
    if (s.status === 'fulfilled') out.push(...s.value)
    else console.error('categorize chunk failed:', s.reason)
  }
  return out
}

// ─── Natural-language rule → structured filter ───────────────────────────────

export interface TxnRule {
  targetCategory: string
  direction?: 'debit' | 'credit'
  txnType?: 'upi' | 'neft' | 'imps' | 'inet'
  amountExact?: number      // rupees
  amountMin?: number        // rupees
  amountMax?: number        // rupees
  descriptionContains?: string[]
  currentCategory?: string  // select txns whose current suggested category is this
  summary: string           // human-readable restatement, for confirmation
}

// Turns "UPI payments of ₹40 are refunds" into a machine filter the server can
// run deterministically. One cheap call; returns null if it can't be parsed.
export async function parseRule(prompt: string): Promise<TxnRule | null> {
  const instruction = `Convert the user's instruction into a JSON filter for selecting Indian bank transactions to bulk-categorise.

Fields (omit any that don't apply):
- targetCategory (REQUIRED): the category to assign. One of: vendor_payment, salary, advertising, shipping, gateway_fee, bank_charges, tax_payment, refund, internal_transfer, customer_receipt, aggregator_receipt, marketplace_remittance, other. If the user names a category not in this list, use their exact snake_case slug.
- direction: "debit" for money sent/paid, "credit" for money received. Default "debit".
- txnType: "upi", "neft", "imps", "inet" if the user specifies a payment method.
- amountExact: a single exact amount in RUPEES (e.g. "₹40" -> 40).
- amountMin / amountMax: an amount range in RUPEES.
- descriptionContains: array of keywords that must appear in the narration.
- currentCategory: if the user says "already marked/categorised as X", put X's category key here.
- summary: one plain-English sentence restating the rule.

Return ONLY JSON. Instruction: "${prompt.replace(/"/g, "'").slice(0, 400)}"`

  try {
    const raw = await generateWithFallback(instruction, {
      responseMimeType: 'application/json',
      maxOutputTokens: 512,
      temperature: 0,
    })
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end === -1) return null
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
    const targetCategory = String(parsed.targetCategory ?? '')
    if (!targetCategory) return null

    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
    const dir = parsed.direction === 'credit' ? 'credit' : parsed.direction === 'debit' ? 'debit' : undefined
    const tt = ['upi', 'neft', 'imps', 'inet'].includes(String(parsed.txnType)) ? (parsed.txnType as TxnRule['txnType']) : undefined
    const kws = Array.isArray(parsed.descriptionContains)
      ? parsed.descriptionContains.map((k) => String(k)).filter(Boolean).slice(0, 6)
      : undefined

    return {
      targetCategory,
      direction: dir,
      txnType: tt,
      amountExact: num(parsed.amountExact),
      amountMin: num(parsed.amountMin),
      amountMax: num(parsed.amountMax),
      descriptionContains: kws?.length ? kws : undefined,
      currentCategory: parsed.currentCategory ? String(parsed.currentCategory) : undefined,
      summary: String(parsed.summary ?? '').slice(0, 200),
    }
  } catch (e) {
    console.error('parseRule failed:', e)
    // Distinguish "no key set up", "AI is rate-limited/down" (both retryable
    // after the user acts) from "genuinely couldn't parse" (rephrase).
    if (e instanceof AINotConfiguredError) throw e
    if (isOverloaded(e)) throw new AIUnavailableError()
    return null
  }
}

// One-time cheap vision pass: converts a bill image to raw text for storage.
// All subsequent Gemini processing uses the stored text (text tokens only).
export async function imageToText(
  imageBuffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
): Promise<string> {
  const result = await getModel('gemini-2.5-flash-lite').generateContent([
    'Extract all text from this invoice image exactly as it appears, preserving line structure. Return only the raw text, no commentary.',
    { inlineData: { data: imageBuffer.toString('base64'), mimeType } },
  ])
  return result.response.text()
}
