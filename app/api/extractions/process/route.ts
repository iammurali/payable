import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import path from 'path'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { extractFromPdfText, imageToText } from '@/lib/gemini'
import { uploadFilePath } from '@/lib/paths'

export const dynamic = 'force-dynamic'

const IMAGE_MIME: Record<string, 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
}

// Reads text for an extraction that has none yet. Images are converted to text
// here (deferred from upload) so a busy AI service never blocks the upload.
async function ensureText(ex: { rawText: string | null; fileType: string | null; fileUrl: string | null }): Promise<string | null> {
  if (ex.rawText) return ex.rawText
  if (ex.fileType === 'image' && ex.fileUrl) {
    const mime = IMAGE_MIME[path.extname(ex.fileUrl).toLowerCase()]
    if (!mime) return null
    const buffer = await readFile(uploadFilePath(ex.fileUrl))
    return imageToText(buffer, mime)
  }
  return null
}

export async function POST(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'GEMINI_API_KEY not configured' }, { status: 500 })
    }

    const body = await req.json()
    const ids: string[] = body.ids ?? []

    if (!ids.length) {
      return NextResponse.json({ error: 'No ids provided' }, { status: 400 })
    }

    const extractions = await prisma.invoiceExtraction.findMany({
      where: { id: { in: ids }, orgId: org.id },
      select: { id: true, rawText: true, fileUrl: true, fileType: true, status: true },
    })

    const results = []

    for (const ex of extractions) {
      if (ex.status === 'confirmed') {
        results.push({ id: ex.id, error: 'Already confirmed' })
        continue
      }

      try {
        const text = await ensureText(ex)
        if (!text) {
          await prisma.invoiceExtraction.update({ where: { id: ex.id }, data: { status: 'failed' } })
          results.push({ id: ex.id, error: 'No readable text — enter the details manually' })
          continue
        }
        // Persist image-derived text so re-runs and manual review can reuse it.
        if (!ex.rawText) {
          await prisma.invoiceExtraction.update({ where: { id: ex.id }, data: { rawText: text } })
        }

        const extraction = await extractFromPdfText(text)
        const { fields, flags } = extraction

        const matchedVendor = fields.vendorName
          ? await prisma.vendor.findFirst({
              where: { orgId: org.id, name: { equals: fields.vendorName, mode: 'insensitive' }, active: true },
            })
          : null

        let detectedBankAccount = null
        if (fields.bankDetails?.last4) {
          if (matchedVendor) {
            const existing = await prisma.vendorBankAccount.findFirst({
              where: { vendorId: matchedVendor.id, last4: fields.bankDetails.last4 },
            })
            if (!existing) detectedBankAccount = { isNew: true, ...fields.bankDetails }
          } else {
            detectedBankAccount = { isNew: true, ...fields.bankDetails }
          }
        }

        await prisma.invoiceExtraction.update({
          where: { id: ex.id },
          data: {
            raw: { ...fields, flags, detectedBankAccount },
            matchedVendorId: matchedVendor?.id ?? null,
            status: 'awaiting_review',
          },
        })

        results.push({ id: ex.id, status: 'awaiting_review', vendorName: fields.vendorName })
      } catch (err) {
        console.error(`[process] failed for ${ex.id}`, err)
        // Mark failed so the reviewer can fall back to manual entry.
        await prisma.invoiceExtraction.update({ where: { id: ex.id }, data: { status: 'failed' } })
        results.push({ id: ex.id, error: 'AI could not read this bill — enter the details manually' })
      }
    }

    return NextResponse.json({ results })
  } catch (e) {
    console.error('[extractions/process]', e)
    return NextResponse.json({ error: 'Process failed' }, { status: 500 })
  }
}
