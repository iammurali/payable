import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import { randomUUID } from 'crypto'

const UPLOADS_DIR = path.join(process.cwd(), 'public', 'uploads')

export async function saveUploadedFile(
  buffer: Buffer,
  originalName: string,
): Promise<{ fileUrl: string; filePath: string }> {
  await mkdir(UPLOADS_DIR, { recursive: true })

  const ext = path.extname(originalName).toLowerCase() || '.bin'
  const filename = `${randomUUID()}${ext}`
  const filePath = path.join(UPLOADS_DIR, filename)

  await writeFile(filePath, buffer)

  return { filePath, fileUrl: `/uploads/${filename}` }
}
