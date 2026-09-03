import { prisma } from './db'

export interface Anomaly {
  id: string
  type: 'duplicate_payment' | 'vendor_spend_spike' | 'new_vendor_large_payment'
  severity: 'high' | 'medium'
  vendorId: string
  vendorName: string
  title: string
  detail: string
  amount: number
  date: string
}

const DUPLICATE_WINDOW_DAYS = 3
const SPIKE_MULTIPLE = 2.5
const NEW_VENDOR_THRESHOLD_PAISE = 2_500_000 // ₹25,000

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Scans confirmed payments for three patterns worth a human's attention:
// two payments to the same vendor for the same amount within a few days
// (the exact shape of the duplicate-payment bug fixed earlier this project),
// a vendor's spend this month running far above their own recent average,
// and an unusually large first-ever payment to a brand-new vendor.
export async function detectAnomalies(orgId: string): Promise<Anomaly[]> {
  const payments = await prisma.payment.findMany({
    where: { orgId },
    select: { id: true, vendorId: true, amount: true, paidOn: true, vendor: { select: { name: true } } },
    orderBy: { paidOn: 'asc' },
  })

  const anomalies: Anomaly[] = []

  // 1. Duplicate payment: same vendor + same amount within DUPLICATE_WINDOW_DAYS.
  const byVendor = new Map<string, typeof payments>()
  for (const p of payments) {
    const list = byVendor.get(p.vendorId) ?? []
    list.push(p)
    byVendor.set(p.vendorId, list)
  }

  for (const [vendorId, list] of byVendor) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        if (Number(a.amount) !== Number(b.amount)) continue
        const gapDays = Math.abs(b.paidOn.getTime() - a.paidOn.getTime()) / (1000 * 60 * 60 * 24)
        if (gapDays > DUPLICATE_WINDOW_DAYS) continue
        anomalies.push({
          id: `dup-${a.id}-${b.id}`,
          type: 'duplicate_payment',
          severity: 'high',
          vendorId,
          vendorName: a.vendor.name,
          title: `Possible duplicate payment to ${a.vendor.name}`,
          detail: `Two payments of the same amount, ${gapDays === 0 ? 'same day' : `${Math.round(gapDays)} day(s) apart`} — worth checking these aren't the same bill paid twice.`,
          amount: Number(a.amount),
          date: b.paidOn.toISOString().split('T')[0],
        })
      }
    }
  }

  // 2. Vendor spend spike: this calendar month vs. the vendor's own trailing average.
  const now = new Date()
  const thisMonth = monthKey(now)
  for (const [vendorId, list] of byVendor) {
    const byMonth = new Map<string, number>()
    for (const p of list) {
      const k = monthKey(p.paidOn)
      byMonth.set(k, (byMonth.get(k) ?? 0) + Number(p.amount))
    }
    const thisMonthTotal = byMonth.get(thisMonth) ?? 0
    if (thisMonthTotal <= 0) continue

    const priorMonths = [...byMonth.entries()].filter(([k]) => k !== thisMonth)
    if (priorMonths.length < 2) continue // need real history, not just one prior month
    const priorAvg = priorMonths.reduce((s, [, v]) => s + v, 0) / priorMonths.length
    if (priorAvg <= 0) continue

    if (thisMonthTotal >= priorAvg * SPIKE_MULTIPLE) {
      anomalies.push({
        id: `spike-${vendorId}-${thisMonth}`,
        type: 'vendor_spend_spike',
        severity: 'medium',
        vendorId,
        vendorName: list[0].vendor.name,
        title: `${list[0].vendor.name} spend is up sharply this month`,
        detail: `₹${(thisMonthTotal / 100).toLocaleString('en-IN')} so far this month vs. a ₹${(priorAvg / 100).toLocaleString('en-IN')} monthly average over the prior ${priorMonths.length} months.`,
        amount: thisMonthTotal,
        date: now.toISOString().split('T')[0],
      })
    }
  }

  // 3. New vendor, unusually large first payment.
  for (const [vendorId, list] of byVendor) {
    if (list.length !== 1) continue // "first payment" signal only means something before a track record exists
    const only = list[0]
    if (Number(only.amount) < NEW_VENDOR_THRESHOLD_PAISE) continue
    anomalies.push({
      id: `newvendor-${only.id}`,
      type: 'new_vendor_large_payment',
      severity: 'medium',
      vendorId,
      vendorName: only.vendor.name,
      title: `Large first payment to a new vendor`,
      detail: `${only.vendor.name} has no payment history before this ₹${(Number(only.amount) / 100).toLocaleString('en-IN')} payment.`,
      amount: Number(only.amount),
      date: only.paidOn.toISOString().split('T')[0],
    })
  }

  return anomalies.sort((a, b) => (a.severity === b.severity ? b.amount - a.amount : a.severity === 'high' ? -1 : 1))
}
