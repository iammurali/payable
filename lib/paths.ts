import path from 'path'

// Base directory for runtime-writable data (uploads, settings).
//
// In the packaged desktop app the Electron main process sets PAYABLE_DATA_DIR to
// a per-user writable folder (app.getPath('userData')), because the app bundle
// itself is read-only. On the server and in local dev the variable is unset and
// we fall back to the app's `public/` dir, which Next serves statically.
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
