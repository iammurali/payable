export type ParsedDescription = {
  txnType: 'upi' | 'neft' | 'imps' | 'inet' | 'other'
  partyName: string | null
  partyUpiId: string | null
  utr: string | null
  refText: string | null
}

// Parses Indian Bank narration descriptions into structured fields.
// Handles UPI, NEFT, INET (internal/salary), and IMPS formats.
export function parseDescription(desc: string): ParsedDescription {
  const d = desc.trim()
  const parts = d.split('/')

  // UPI: IFSC/NAME/(MASKED_ACCT/)UPI_ID/UPI/UTR/REF/BRANCH...
  // Detect by finding a part that equals "UPI" (case-insensitive)
  const upiIdx = parts.findIndex((p) => p.trim().toUpperCase() === 'UPI')
  if (upiIdx >= 2) {
    let upiId: string | null = null
    // The UPI ID is the part immediately before "UPI" that contains @
    for (let i = upiIdx - 1; i >= 1; i--) {
      if (parts[i].trim().includes('@')) {
        upiId = parts[i].trim()
        break
      }
    }
    // Name is at index 1 unless it looks like a UPI ID itself
    const rawName = parts[1]?.trim().replace(/\s+/g, ' ') ?? null
    const partyName = rawName && !rawName.includes('@') ? rawName : null
    const utr = parts[upiIdx + 1]?.trim() || null
    const refText = parts[upiIdx + 2]?.trim() || null

    return { txnType: 'upi', partyName, partyUpiId: upiId, utr, refText }
  }

  // NEFT from: "TRANSFER FROM ACCT NEFT/IFSC/UTR/NAME//BRANCH..."
  if (d.toUpperCase().startsWith('TRANSFER FROM') && d.toUpperCase().includes('NEFT')) {
    // parts: ["TRANSFER FROM ACCT NEFT", IFSC, UTR, NAME, "", BRANCH...]
    const partyName = parts[3]?.trim() || null
    const utr = parts[2]?.trim() || null
    return { txnType: 'neft', partyName, partyUpiId: null, utr, refText: null }
  }

  // INET / internal transfer (salary): "NAME /TRANSFER TO ACCT INET/UTR/REF/BRANCH..."
  if (parts.length > 1 && parts[1].toUpperCase().includes('TRANSFER TO') && parts[1].toUpperCase().includes('INET')) {
    const partyName = parts[0].trim().replace(/\s+/g, ' ')
    const utr = parts[2]?.trim() || null
    const refText = parts[3]?.trim() || null
    return { txnType: 'inet', partyName, partyUpiId: null, utr, refText }
  }

  // NEFT/internal with Razorpay or similar gateway: "NAME /TRANSFER TO ACCT REF/..."
  if (parts.length > 1 && parts[1].toUpperCase().includes('TRANSFER TO')) {
    const partyName = parts[0].trim().replace(/\s+/g, ' ')
    const refText = parts[2]?.trim() || null
    return { txnType: 'neft', partyName, partyUpiId: null, utr: null, refText }
  }

  if (d.toUpperCase().includes('IMPS')) {
    return { txnType: 'imps', partyName: null, partyUpiId: null, utr: null, refText: null }
  }

  return { txnType: 'other', partyName: null, partyUpiId: null, utr: null, refText: null }
}
