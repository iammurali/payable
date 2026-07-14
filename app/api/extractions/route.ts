import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { saveUploadedFile } from '@/lib/storage'

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const PDF_TYPE = 'application/pdf'

export async function POST(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const formData = await req.formData()
    const files = formData.getAll('file')

    if (!files.length) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 })
    }

    const results = []

    for (const file of files) {
      if (!(file instanceof File)) continue

      const mimeType = file.type || 'application/octet-stream'
      const isPdf = mimeType === PDF_TYPE
      const isImage = IMAGE_TYPES.has(mimeType)

      if (!isPdf && !isImage) {
        results.push({ name: file.name, error: `Unsupported type: ${mimeType}` })
        continue
      }

      const buffer = Buffer.from(await file.arrayBuffer())
      const { fileUrl } = await saveUploadedFile(buffer, file.name)
      const fileType = isPdf ? 'pdf' : 'image'

      // Upload must never depend on the AI service (it may be down or rate
      // limited). PDFs get their text now via pdf-parse; images defer the vision
      // step to "Extract with AI". Any failure here still lands the bill in the
      // queue with no text, where it can be extracted later or entered manually.
      let rawText: string | null = null
      if (isPdf) {
        try {
          const { PDFParse } = await import('pdf-parse')
          const parser = new PDFParse({ data: buffer })
          const data = await parser.getText()
          rawText = data.text.trim() || null
        } catch (err) {
          console.error('[extractions/upload] pdf-parse failed', err)
        }
      }

      const record = await prisma.invoiceExtraction.create({
        data: {
          orgId: org.id,
          uploadedBy: user?.id ?? null,
          fileUrl,
          fileType,
          rawText,
          status: 'pending_ai',
        },
      })

      results.push({ id: record.id, name: file.name, fileUrl, fileType, status: 'pending_ai' })
    }

    return NextResponse.json({ saved: results })
  } catch (e) {
    console.error('[extractions/upload]', e)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status')

    const where: any = { orgId: org.id }
    if (status) where.status = status

    const extractions = await prisma.invoiceExtraction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fileUrl: true,
        fileType: true,
        status: true,
        createdAt: true,
        invoiceId: true,
        raw: true,
        matchedVendor: { select: { name: true } },
      },
    })

    return NextResponse.json({ extractions })
  } catch (e) {
    console.error('[extractions/list]', e)
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  }
}
