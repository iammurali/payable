import { NextResponse } from 'next/server'
import { getViewerRole } from './settings'

// Call as the first line of any mutating route handler. Returns a 403
// response to return immediately when this install is in Auditor mode,
// or null when the write should proceed.
export function auditorBlocked(): NextResponse | null {
  if (getViewerRole() === 'auditor') {
    return NextResponse.json(
      { error: 'This workspace is in Auditor mode (read-only). Switch modes in Company Account to make changes.' },
      { status: 403 },
    )
  }
  return null
}
