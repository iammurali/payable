import { NextRequest, NextResponse } from 'next/server'
import { restoreBackupArchive } from '@/lib/backup'
import { auditorBlocked } from '@/lib/auth-guard'

export async function POST(req: NextRequest) {
  const authBlock = auditorBlocked()
  if (authBlock) return authBlock
  try {
    const formData = await req.formData()
    const file = formData.get('file')

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No backup file provided' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const result = await restoreBackupArchive(buffer)

    return NextResponse.json({
      success: true,
      message: 'Backup restored successfully',
      orgName: result.orgName,
      summary: result.summary,
    })
  } catch (error: any) {
    console.error('[backup/import] Failed to restore backup archive', error)
    return NextResponse.json({ error: error.message || 'Backup restore failed' }, { status: 500 })
  }
}
