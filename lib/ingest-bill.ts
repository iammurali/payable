import { prisma } from './db'
import { saveUploadedFile } from './storage'

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const PDF_TYPE = 'application/pdf'

export function isSupportedBillType(mimeType: string): boolean {
  return mimeType === PDF_TYPE || IMAGE_TYPES.has(mimeType)
}

// Shared by the manual "Upload bills" flow and email-forwarding ingestion —
// both just need to turn a file buffer into a Bill Queue row in "Pending AI",
// with best-effort PDF text extraction up front so the queue isn't empty
// while waiting on the (possibly rate-limited/offline) AI step.
export async function ingestBillFile(params: {
  orgId: string
  userId: string | null
  buffer: Buffer
  filename: string
  mimeType: string
}): Promise<{ id: string; fileUrl: string; fileType: 'pdf' | 'image' }> {
  const { orgId, userId, buffer, filename, mimeType } = params
  const isPdf = mimeType === PDF_TYPE
  const fileType: 'pdf' | 'image' = isPdf ? 'pdf' : 'image'

  const { fileUrl } = await saveUploadedFile(buffer, filename)

  let rawText: string | null = null
  if (isPdf) {
    try {
      const { PDFParse } = await import('pdf-parse')
      const parser = new PDFParse({ data: buffer })
      const data = await parser.getText()
      rawText = data.text.trim() || null
    } catch (err) {
      console.error('[ingest-bill] pdf-parse failed', err)
    }
  }

  const record = await prisma.invoiceExtraction.create({
    data: {
      orgId,
      uploadedBy: userId,
      fileUrl,
      fileType,
      rawText,
      status: 'pending_ai',
    },
  })

  return { id: record.id, fileUrl, fileType }
}
