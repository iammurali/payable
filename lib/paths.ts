import path from 'path'

// Base directory for runtime-writable data (uploads, settings).
//
// If PAYABLE_DATA_DIR is set, it points to a writable directory outside the
// read-only app bundle. Otherwise fall back to the app's `public/` dir, which
// Next serves statically.
export function dataDir(): string {
  return process.env.PAYABLE_DATA_DIR ?? path.join(process.cwd(), 'public')
}

export function uploadsDir(): string {
  return path.join(dataDir(), 'uploads')
}

// Absolute on-disk path for a stored file whose public URL is `/uploads/<name>`.
export function uploadFilePath(fileUrl: string): string {
  // fileUrl is like "/uploads/<uuid>.<ext>"; strip the leading slash and join.
  return path.join(dataDir(), fileUrl.replace(/^\/+/, ''))
}
