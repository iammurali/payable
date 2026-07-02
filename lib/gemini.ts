import { GoogleGenerativeAI } from '@google/generative-ai'

const genai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!)
const model = genai.getGenerativeModel({ model: 'gemini-2.5-flash-lite' })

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
  const result = await model.generateContent(prompt)
  const raw = result.response.text()
  const parsed = parseGeminiJson(raw)
  const { flags, ...fields } = parsed
  return { fields, flags, rawResponse: raw }
}

export async function extractFromImage(
  imageBuffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
): Promise<ExtractionResult> {
  const result = await model.generateContent([
    EXTRACTION_PROMPT,
    { inlineData: { data: imageBuffer.toString('base64'), mimeType } },
  ])
  const raw = result.response.text()
  const parsed = parseGeminiJson(raw)
  const { flags, ...fields } = parsed
  return { fields, flags, rawResponse: raw }
}

// One-time cheap vision pass: converts a bill image to raw text for storage.
// All subsequent Gemini processing uses the stored text (text tokens only).
export async function imageToText(
  imageBuffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
): Promise<string> {
  const result = await model.generateContent([
    'Extract all text from this invoice image exactly as it appears, preserving line structure. Return only the raw text, no commentary.',
    { inlineData: { data: imageBuffer.toString('base64'), mimeType } },
  ])
  return result.response.text()
}
