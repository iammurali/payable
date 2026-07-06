export type ParsedDescription = {
  txnType: 'upi' | 'neft' | 'imps' | 'inet' | 'other'
  partyName: string | null
  partyUpiId: string | null
  utr: string | null
  refText: string | null
}

function clean(s: string | undefined | null): string | null {
  const v = s?.trim().replace(/\s+/g, ' ')
  return v || null
}

// First slash-part after `from` that has content and isn't the branch suffix.
function firstRef(parts: string[], from: number): string | null {
  for (let i = from; i < parts.length; i++) {
    const v = clean(parts[i])
    if (v && !v.toUpperCase().startsWith('BRANCH')) return v
  }
  return null
}

// Parses Indian Bank narration descriptions into structured fields.
// Handles UPI, NEFT/RTGS (both directions), IMPS (both directions),
// INET (internal/salary), cheques, and TIN/misc transfers.
export function parseDescription(desc: string): ParsedDescription {
  // "W/O" (wife of), "S/O", "D/O", "C/O" appear inside party names and would
  // break slash-splitting — normalize to a dot form ("W.O") before parsing.
  const d = desc.trim().replace(/\b([WSDC])\/O\b/gi, '$1.O')
  const D = d.toUpperCase()
  const parts = d.split('/')
  const P = parts.map((p) => p.trim().toUpperCase())

  // UPI: IFSC/NAME/(MASKED_ACCT/)UPI_ID/UPI/UTR/REF/BRANCH...
  // Detect by finding a part that equals "UPI" (case-insensitive)
  const upiIdx = P.findIndex((p) => p === 'UPI')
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
    const rawName = clean(parts[1])
    const partyName = rawName && !rawName.includes('@') ? rawName : null
    const utr = clean(parts[upiIdx + 1])
    const refText = clean(parts[upiIdx + 2])

    return { txnType: 'upi', partyName, partyUpiId: upiId, utr, refText }
  }

  // NEFT in: "TRANSFER FROM ACCT NEFT/IFSC/UTR/NAME//BRANCH..."
  if (D.startsWith('TRANSFER FROM') && D.includes('NEFT')) {
    // parts: ["TRANSFER FROM ACCT NEFT", IFSC, UTR, NAME, "", BRANCH...]
    return { txnType: 'neft', partyName: clean(parts[3]), partyUpiId: null, utr: clean(parts[2]), refText: null }
  }

  // NEFT/RTGS out: "TRANSFER TO ACCT Txn Amt.X Charges.Y[/NOTE…]/NEFT/BANKCODE/UTR/NAME/ /REF/BRANCH..."
  // The remitter note may itself contain slashes and sit before the NEFT marker,
  // so positions are anchored on the NEFT/RTGS part, not fixed indices.
  if (P[0]?.startsWith('TRANSFER TO')) {
    const nIdx = P.findIndex((p) => p === 'NEFT' || p === 'RTGS')
    if (nIdx >= 1) {
      const preNote = clean(parts.slice(1, nIdx).join('/'))
      return {
        txnType: 'neft',
        partyName: clean(parts[nIdx + 3]),
        partyUpiId: null,
        utr: clean(parts[nIdx + 2]),
        refText: preNote ?? firstRef(parts, nIdx + 4),
      }
    }
  }

  // INET / internal transfer (salary): "NAME /TRANSFER TO ACCT INET/UTR/REF/BRANCH..."
  if (parts.length > 1 && P[1].includes('TRANSFER TO') && P[1].includes('INET')) {
    return { txnType: 'inet', partyName: clean(parts[0]), partyUpiId: null, utr: clean(parts[2]), refText: clean(parts[3]) }
  }

  // NEFT/internal with Razorpay or similar gateway: "NAME /TRANSFER TO ACCT REF/..."
  if (parts.length > 1 && P[1].includes('TRANSFER TO')) {
    return { txnType: 'neft', partyName: clean(parts[0]), partyUpiId: null, utr: null, refText: clean(parts[2]) }
  }

  // IMPS out: "TRANSFER TO ACCT NAME/BENEF_ACCT/IFSC/REF//IMPS/P2A/UTR//BRANCH..."
  // Commission lines have no name: "TRANSFER TO ACCT /IMPS COMMISSION CHARGES/UTR//BRANCH..."
  if (D.startsWith('TRANSFER TO') && D.includes('IMPS')) {
    const name = clean(parts[0].replace(/^TRANSFER TO\s+\d+/i, ''))
    const p2aIdx = P.findIndex((p) => p === 'P2A')
    const utr = p2aIdx >= 0 ? clean(parts[p2aIdx + 1]) : null
    const refText = clean(parts[3])
    return { txnType: 'imps', partyName: name, partyUpiId: null, utr, refText }
  }

  // IMPS in: "TRANSFER FROM ACCT /IMPS/P2A/UTR/ /REF/NAME/BRANCH..."
  if (D.startsWith('TRANSFER FROM') && D.includes('IMPS')) {
    const p2aIdx = P.findIndex((p) => p === 'P2A')
    const utr = p2aIdx >= 0 ? clean(parts[p2aIdx + 1]) : null
    // Name is the last meaningful part before the BRANCH suffix
    let name: string | null = null
    for (let i = parts.length - 1; i > p2aIdx + 1; i--) {
      const v = clean(parts[i])
      if (v && !v.toUpperCase().startsWith('BRANCH')) {
        name = v
        break
      }
    }
    const refText = p2aIdx >= 0 ? firstRef(parts, p2aIdx + 2) : null
    // The ref (e.g. order id) often precedes the name; don't return the name as ref.
    return { txnType: 'imps', partyName: name, partyUpiId: null, utr, refText: refText === name ? null : refText }
  }

  if (D.includes('IMPS')) {
    return { txnType: 'imps', partyName: null, partyUpiId: null, utr: null, refText: null }
  }

  // Cheque: "NAME /BRANCH : X/Chq No:NNN"
  const chqIdx = P.findIndex((p) => p.startsWith('CHQ NO'))
  if (chqIdx >= 0) {
    const name = clean(parts[0])
    const partyName = name && !name.toUpperCase().startsWith('TRANSFER') && !name.toUpperCase().startsWith('BRANCH') ? name : null
    return { txnType: 'other', partyName, partyUpiId: null, utr: null, refText: clean(parts[chqIdx]) }
  }

  // Misc outbound: "TRANSFER TO ACCT  TIN PAYMENT/REF/BRANCH..."
  const misc = parts[0]?.match(/^TRANSFER TO\s+\d+\s+(.+)$/i)
  if (misc) {
    return { txnType: 'other', partyName: clean(misc[1]), partyUpiId: null, utr: null, refText: firstRef(parts, 1) }
  }

  return { txnType: 'other', partyName: null, partyUpiId: null, utr: null, refText: null }
}
