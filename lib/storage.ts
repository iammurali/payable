import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import { randomUUID } from 'crypto'
import { uploadsDir } from './paths'

export async function saveUploadedFile(
  buffer: Buffer,
  originalName: string,
): Promise<{ fileUrl: string; filePath: string }> {
  const dir = uploadsDir()
  await mkdir(dir, { recursive: true })

  const ext = path.extname(originalName).toLowerCase() || '.bin'
  const filename = `${randomUUID()}${ext}`
  const filePath = path.join(dir, filename)

  await writeFile(filePath, buffer)

  return { filePath, fileUrl: `/uploads/${filename}` }
}
