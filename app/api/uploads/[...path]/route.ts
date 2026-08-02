import { NextResponse } from 'next/server'
import { readFile, stat } from 'fs/promises'
import path from 'path'
import { uploadsDir } from '@/lib/paths'

export const dynamic = 'force-dynamic'

const CONTENT_TYPE: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

// Serves runtime-uploaded files. Next only serves the read-only `public/` dir
// statically at build time, so files written at runtime to the writable data
// dir (packaged desktop app) need an explicit handler. A `/uploads/*` rewrite
// routes here only when the file isn't found in `public/` (server/dev keep
// serving statically).
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const { path: segments } = await params
    const base = uploadsDir()
    // Resolve and confine to uploadsDir to prevent path traversal.
    const target = path.resolve(base, ...segments)
    if (target !== base && !target.startsWith(base + path.sep)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    const info = await stat(target).catch(() => null)
    if (!info || !info.isFile()) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const buffer = await readFile(target)
    const type = CONTENT_TYPE[path.extname(target).toLowerCase()] ?? 'application/octet-stream'
    return new NextResponse(new Uint8Array(buffer), {
      headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' },
    })
  } catch (e) {
    console.error('[uploads/serve]', e)
    return NextResponse.json({ error: 'Failed to load file' }, { status: 500 })
  }
}
