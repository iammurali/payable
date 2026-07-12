export function inr(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

// Short form for chart labels: ₹1.2Cr, ₹48.2L, ₹85K.
export function inrCompact(paise: number): string {
  const r = paise / 100
  const fmt = (v: number) => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, ''))
  if (r >= 1e7) return '₹' + fmt(r / 1e7) + 'Cr'
  if (r >= 1e5) return '₹' + fmt(r / 1e5) + 'L'
  if (r >= 1e3) return '₹' + fmt(r / 1e3) + 'K'
  return '₹' + Math.round(r)
}

export function toRupees(paise: number): number {
  return paise / 100
}

export function toPaise(rupees: number): number {
  return Math.round(rupees * 100)
}
