import { NextRequest, NextResponse } from 'next/server'
import { getViewerRole, setViewerRole, type ViewerRole } from '@/lib/settings'

export const dynamic = 'force-dynamic'

const VALID_ROLES: ViewerRole[] = ['owner', 'accountant', 'auditor']

export async function GET() {
  return NextResponse.json({ viewerRole: getViewerRole() })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const role = body?.viewerRole
  if (typeof role !== 'string' || !VALID_ROLES.includes(role as ViewerRole)) {
    return NextResponse.json({ error: 'viewerRole must be one of: owner, accountant, auditor' }, { status: 400 })
  }
  setViewerRole(role as ViewerRole)
  return NextResponse.json({ viewerRole: role })
}
