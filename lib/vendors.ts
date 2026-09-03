// Legal-entity suffixes stripped when comparing vendor names loosely — an
// invoice extracted as "Sri Sabari Packing Industry" should still match an
// existing vendor "Sri Sabari Packing" rather than spawn a near-duplicate.
// Longest phrases first so "private limited" strips before a bare "limited".
const LEGAL_SUFFIXES = [
  'private limited', 'pvt ltd', 'pvt limited', 'private ltd',
  'limited', 'industries', 'industry', 'company', 'corporation',
  'llp', 'ltd', 'inc', 'corp', 'co',
]

export function normalizeVendorName(name: string): string {
  let n = name.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
  let changed = true
  while (changed) {
    changed = false
    for (const suffix of LEGAL_SUFFIXES) {
      if (n === suffix) {
        n = ''
        changed = true
      } else if (n.endsWith(' ' + suffix)) {
        n = n.slice(0, -(suffix.length + 1)).trim()
        changed = true
      }
    }
  }
  return n
}
