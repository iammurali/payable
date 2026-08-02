import { NextResponse } from 'next/server'
import { createBackupArchive } from '@/lib/backup'

export async function GET() {
  try {
    const { buffer, filename } = await createBackupArchive()

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buffer.length.toString(),
      },
    })
  } catch (error: any) {
    console.error('[backup/export] Failed to generate backup archive', error)
    return NextResponse.json({ error: error.message || 'Backup generation failed' }, { status: 500 })
  }
}
