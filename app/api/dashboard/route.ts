import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { getDefaultOrg } from '@/lib/org'

export async function GET() {
  try {
    const org = await getDefaultOrg()
    if (!org) return NextResponse.json({ error: 'No org' }, { status: 404 })

    const today = new Date()
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
    const endOfWeek = new Date(today)
    endOfWeek.setDate(today.getDate() + 7)

    const [invoices, vendors, pendingReview, unmatchedTxns, recentActivity] = await Promise.all([
      prisma.invoice.findMany({
        where: { orgId: org.id },
        include: { vendor: true },
      }),
      prisma.vendor.count({ where: { orgId: org.id, active: true } }),
      prisma.invoice.count({ where: { orgId: org.id, status: 'pending_review' } }),
      prisma.bankTransaction.count({
        where: {
          orgId: org.id,
          direction: 'debit',
          matchState: { in: ['unmatched', 'searching', 'suggested'] },
          AND: [
            { OR: [{ category: null }, { category: 'vendor_payment' }] },
            {
              OR: [
                { payeeId: null },
                { payee: { categoryConfirmed: false } },
                { payee: { category: 'vendor_payment' } },
              ],
            },
          ],
        },
      }),
      prisma.auditEvent.findMany({
        where: { orgId: org.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ])

    const openStatuses = ['unpaid', 'partially_paid', 'overdue'] as const

    let totalAP = BigInt(0)
    let openCount = 0
    let overdue = BigInt(0)
    let dueThisWeek = BigInt(0)
    let dueLater = BigInt(0)
    let paidThisMonth = BigInt(0)
    let paidThisMonthCount = 0

    const attention: Array<{ kind: string; title: string; sub: string; amount: number | null; href: string }> = []
    const upcoming: Array<{
      id: string
      vendorName: string
      number: string
      amountRemaining: number
      dueDate: string
      status: string
    }> = []

    for (const inv of invoices) {
      const remaining = inv.total - inv.amountPaid
      const remainingNum = Number(remaining)

      if (openStatuses.includes(inv.status as 'unpaid' | 'partially_paid' | 'overdue')) {
        totalAP += remaining
        openCount++

        if (inv.status === 'overdue') {
          overdue += remaining
        } else if (inv.dueDate) {
          const due = new Date(inv.dueDate)
          if (due >= today && due <= endOfWeek) {
            dueThisWeek += remaining
          } else if (due > endOfWeek) {
            dueLater += remaining
          }
        }
      }

      if (inv.status === 'paid' && inv.updatedAt >= startOfMonth) {
        paidThisMonth += inv.total
        paidThisMonthCount++
      }

      if (inv.status === 'pending_review') {
        attention.push({
          kind: 'review',
          title: `${inv.number} · ${inv.vendor.name}`,
          sub: 'Extracted — confirm details',
          amount: remainingNum,
          href: `/invoices/${inv.id}`,
        })
      }

      if (inv.status === 'overdue' && inv.dueDate) {
        const daysOverdue = Math.floor((today.getTime() - new Date(inv.dueDate).getTime()) / 86400000)
        attention.push({
          kind: 'overdue',
          title: `${inv.number} · ${inv.vendor.name}`,
          sub: `Overdue by ${daysOverdue} day${daysOverdue !== 1 ? 's' : ''}`,
          amount: remainingNum,
          href: `/invoices/${inv.id}`,
        })
      }

      if (inv.status !== 'paid' && inv.status !== 'pending_review' && inv.dueDate) {
        upcoming.push({
          id: inv.id,
          vendorName: inv.vendor.name,
          number: inv.number,
          amountRemaining: remainingNum,
          dueDate: inv.dueDate.toISOString().split('T')[0],
          status: inv.status,
        })
      }
    }

    const suggestedHighCount = await prisma.matchSuggestion.count({
      where: {
        transaction: { orgId: org.id },
        confidence: 'high',
        isAccepted: null,
      },
    })

    if (suggestedHighCount > 0) {
      attention.splice(pendingReview, 0, {
        kind: 'match',
        title: `${suggestedHighCount} bank match${suggestedHighCount !== 1 ? 'es' : ''} awaiting approval`,
        sub: 'Reconciliation',
        amount: null,
        href: '/reconciliation',
      })
    }

    upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate))

    return NextResponse.json({
      summary: {
        totalAP: Number(totalAP),
        openCount,
        vendorCount: vendors,
        activeVendors: vendors,
        overdue: Number(overdue),
        dueThisWeek: Number(dueThisWeek),
        dueLater: Number(dueLater),
        pendingReviewCount: pendingReview,
        unmatchedTxnCount: unmatchedTxns,
        paidThisMonth: Number(paidThisMonth),
        paidThisMonthCount,
      },
      attention: attention.slice(0, 6),
      upcoming: upcoming.slice(0, 8),
      recentActivity: recentActivity.map((e) => ({
        kind: e.kind,
        message: e.message,
        at: e.createdAt.toISOString(),
      })),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
