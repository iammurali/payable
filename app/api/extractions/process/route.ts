import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { extractFromPdfText } from '@/lib/gemini'

export const dynamic = 'force-dynamic'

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
      if (!ex.rawText) {
        results.push({ id: ex.id, error: 'No text stored — re-upload this bill' })
        continue
      }

      try {
        const extraction = await extractFromPdfText(ex.rawText)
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
