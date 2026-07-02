import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'
import { InvoiceStatus } from '@/app/generated/prisma/client'

export async function GET(req: NextRequest) {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status')
    const q = searchParams.get('q')
    const cursor = searchParams.get('cursor')
    const take = 50

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: any = { orgId: org.id }
    if (status && status !== 'all') where.status = status as InvoiceStatus
    if (q) {
      where.OR = [
        { number: { contains: q, mode: 'insensitive' } },
        { vendor: { name: { contains: q, mode: 'insensitive' } } },
      ]
    }
    const vendorId = searchParams.get('vendorId')
    const number = searchParams.get('number')
    if (vendorId) where.vendorId = vendorId
    if (number) where.number = { equals: number, mode: 'insensitive' }

    const [items, totalCount] = await Promise.all([
      prisma.invoice.findMany({
        where,
        include: { vendor: true },
        orderBy: { createdAt: 'desc' },
        take: take + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      prisma.invoice.count({ where }),
    ])

    const hasMore = items.length > take
    const data = hasMore ? items.slice(0, take) : items
    const nextCursor = hasMore ? data[data.length - 1].id : null

    return NextResponse.json({
      items: data.map((inv) => ({
        id: inv.id,
        number: inv.number,
        vendorId: inv.vendorId,
        vendorName: inv.vendor.name,
        issueDate: inv.issueDate.toISOString().split('T')[0],
        dueDate: inv.dueDate ? inv.dueDate.toISOString().split('T')[0] : null,
        subtotal: Number(inv.subtotal),
        tax: Number(inv.tax),
        total: Number(inv.total),
        amountPaid: Number(inv.amountPaid),
        amountRemaining: Number(inv.total - inv.amountPaid),
        status: inv.status,
      })),
      nextCursor,
      totalCount,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
