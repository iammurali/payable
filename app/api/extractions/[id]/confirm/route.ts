import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { Prisma } from '@/app/generated/prisma/client'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { fields, addDetectedBankAccount, vendorId: pickedVendorId, newVendorName } = body

    const extraction = await prisma.invoiceExtraction.findUnique({ where: { id } })
    if (!extraction || extraction.orgId !== org.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const raw = (extraction.raw as Record<string, unknown> | null) ?? {}

    // Vendor: an explicitly picked existing vendor wins; otherwise create one
    // from the typed new-vendor name (or fall back to the auto-matched vendor /
    // extracted name for older extractions).
    let vendorId: string | null = null
    if (pickedVendorId) {
      const v = await prisma.vendor.findFirst({ where: { id: pickedVendorId, orgId: org.id } })
      if (!v) return NextResponse.json({ error: 'Selected vendor not found' }, { status: 400 })
      vendorId = v.id
    } else if (newVendorName?.trim() || fields?.vendorName?.trim()) {
      const name = (newVendorName ?? fields.vendorName).trim()
      const newVendor = await prisma.vendor.create({ data: { orgId: org.id, name } })
      vendorId = newVendor.id
    } else if (extraction.matchedVendorId) {
      vendorId = extraction.matchedVendorId
    }
    if (!vendorId) return NextResponse.json({ error: 'Pick or name a vendor' }, { status: 400 })

    // Required invoice fields — enforced here so manual entry (no AI raw) is safe.
    if (!fields?.invoiceNumber?.trim()) return NextResponse.json({ error: 'Invoice number is required' }, { status: 400 })
    if (!fields?.invoiceDate) return NextResponse.json({ error: 'Invoice date is required' }, { status: 400 })
    if (!(Number(fields?.total) > 0)) return NextResponse.json({ error: 'Total must be greater than zero' }, { status: 400 })

    if (addDetectedBankAccount && raw.detectedBankAccount) {
      const dba = raw.detectedBankAccount as { bankName: string; last4: string; ifsc?: string }
      await prisma.vendorBankAccount.create({
        data: {
          vendorId,
          bankName: dba.bankName,
          last4: dba.last4,
          ifsc: dba.ifsc ?? null,
          isPrimary: false,
        },
      })
    }

    const invoice = await prisma.invoice.create({
      data: {
        orgId: org.id,
        vendorId,
        number: fields.invoiceNumber.trim(),
        issueDate: new Date(fields.invoiceDate),
        dueDate: fields?.dueDate ? new Date(fields.dueDate) : null,
        subtotal: BigInt(Math.round(Number(fields?.subtotal) || 0)),
        tax: BigInt(Math.round(Number(fields?.tax) || 0)),
        total: BigInt(Math.round(Number(fields.total))),
        amountPaid: BigInt(0),
        status: 'unpaid',
        source: 'upload',
        fileUrl: extraction.fileUrl ?? null,
        fileType: extraction.fileType ?? null,
      },
    })

    await prisma.invoiceExtraction.update({
      where: { id },
      data: { status: 'confirmed', invoiceId: invoice.id },
    })

    await prisma.auditEvent.create({
      data: {
        orgId: org.id,
        actorId: user?.id,
        kind: 'pending',
        entityType: 'invoice',
        entityId: invoice.id,
        message: `Invoice ${invoice.number} confirmed from extraction and marked Unpaid`,
      },
    })

    return NextResponse.json({ invoiceId: invoice.id })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json(
        { error: 'An invoice with this number already exists for this vendor. Change the invoice number to save it.' },
        { status: 409 },
      )
    }
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
