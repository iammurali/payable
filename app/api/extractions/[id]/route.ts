import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { auditorBlocked } from '@/lib/auth-guard'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const extraction = await prisma.invoiceExtraction.findUnique({
      where: { id },
      include: { matchedVendor: { select: { id: true, name: true } } },
    })

    if (!extraction || extraction.orgId !== org.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    return NextResponse.json({ extraction })
  } catch (e) {
    console.error('[extractions/get]', e)
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const extraction = await prisma.invoiceExtraction.findUnique({ where: { id } })
    if (!extraction || extraction.orgId !== org.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    if (extraction.status === 'confirmed') {
      return NextResponse.json({ error: 'Cannot delete a confirmed extraction — delete the invoice instead.' }, { status: 409 })
    }

    await prisma.invoiceExtraction.delete({ where: { id } })

    return NextResponse.json({ deleted: true })
  } catch (e) {
    console.error('[extractions/delete]', e)
    return NextResponse.json({ error: 'Failed to delete' }, { status: 500 })
  }
}
