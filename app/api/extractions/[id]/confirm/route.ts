import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'
import { Prisma } from '@/app/generated/prisma/client'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const body = await req.json()
    const { fields, addDetectedBankAccount } = body

    const extraction = await prisma.invoiceExtraction.findUnique({ where: { id } })
    if (!extraction) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const raw = extraction.raw as Record<string, unknown>

    let vendorId = extraction.matchedVendorId
    if (!vendorId && fields?.vendorName) {
      const newVendor = await prisma.vendor.create({
        data: { orgId: org.id, name: fields.vendorName },
      })
      vendorId = newVendor.id
    }
    if (!vendorId) return NextResponse.json({ error: 'No vendor' }, { status: 400 })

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
        number: fields?.invoiceNumber ?? (raw.invoiceNumber as string),
        issueDate: new Date(fields?.invoiceDate ?? (raw.invoiceDate as string)),
        dueDate: fields?.dueDate ? new Date(fields.dueDate) : null,
        subtotal: BigInt(fields?.subtotal ?? (raw.subtotal as number)),
        tax: BigInt(fields?.tax ?? (raw.tax as number)),
        total: BigInt(fields?.total ?? (raw.total as number)),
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
