import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg, getDefaultUser } from '@/lib/org'

export async function POST(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    const user = await getDefaultUser()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    let text = ''
    const contentType = req.headers.get('content-type') ?? ''

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData()
      const file = formData.get('file')
      if (file && file instanceof File) {
        text = await file.text()
      }
    } else {
      const body = await req.json()
      text = body.text ?? ''
    }

    const today = new Date('2026-06-18')
    const dueDate = new Date(today)
    dueDate.setDate(dueDate.getDate() + 30)

    const matchedVendor = await prisma.vendor.findFirst({
      where: { orgId: org.id, name: { contains: 'Acme', mode: 'insensitive' } },
    })

    const raw = {
      vendorName: 'Acme Packaging',
      invoiceNumber: 'INV-4631',
      invoiceDate: '2026-06-18',
      dueDate: dueDate.toISOString().split('T')[0],
      subtotal: 5847500,
      tax: 1052500,
      total: 6900000,
      lineItems: [
        { description: 'Corrugated boxes — 5 ply (1000 units)', qty: 1000, amount: 4200000 },
        { description: 'Bubble wrap roll 50m', qty: 10, amount: 1647500 },
      ],
      detectedBankAccount: {
        bankName: 'Yes Bank',
        last4: '7731',
        ifsc: 'YESB0001122',
      },
    }

    const extraction = await prisma.invoiceExtraction.create({
      data: {
        orgId: org.id,
        uploadedBy: user?.id,
        raw,
        matchedVendorId: matchedVendor?.id ?? null,
        status: 'awaiting_review',
      },
    })

    return NextResponse.json({
      id: extraction.id,
      status: 'awaiting_review',
      fields: {
        vendorName: raw.vendorName,
        matchedVendorId: matchedVendor?.id ?? null,
        matchedVendorName: matchedVendor?.name ?? null,
        isNewVendor: !matchedVendor,
        invoiceNumber: raw.invoiceNumber,
        invoiceDate: raw.invoiceDate,
        dueDate: raw.dueDate,
        subtotal: raw.subtotal,
        tax: raw.tax,
        total: raw.total,
        lineItems: raw.lineItems,
      },
      flags: { lowConfidenceDueDate: true, lowConfidenceTax: true },
      detectedBankAccount: {
        isNew: true,
        bankName: raw.detectedBankAccount.bankName,
        last4: raw.detectedBankAccount.last4,
        ifsc: raw.detectedBankAccount.ifsc,
      },
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
