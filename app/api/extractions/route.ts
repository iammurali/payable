import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { ingestBillFile, isSupportedBillType } from '@/lib/ingest-bill'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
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
      if (!isSupportedBillType(mimeType)) {
        results.push({ name: file.name, error: `Unsupported type: ${mimeType}` })
        continue
      }

      const buffer = Buffer.from(await file.arrayBuffer())
      const { id, fileUrl, fileType } = await ingestBillFile({
        orgId: org.id,
        userId: user?.id ?? null,
        buffer,
        filename: file.name,
        mimeType,
      })

      results.push({ id, name: file.name, fileUrl, fileType, status: 'pending_ai' })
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
