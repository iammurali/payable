'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function DeleteCardButton({ cardId }: { cardId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function handleDelete() {
    setBusy(true)
    const res = await fetch(`/api/dashboard-cards/${cardId}`, { method: 'DELETE' })
    setBusy(false)
    if (res.ok) router.refresh()
  }

  return (
    <button
      onClick={handleDelete}
      disabled={busy}
      title="Delete card"
      style={{
        background: 'none', border: 'none', color: 'var(--text-muted)', cursor: busy ? 'default' : 'pointer',
        fontSize: 15, lineHeight: 1, padding: 2, opacity: busy ? 0.5 : 1,
      }}
    >
      ×
    </button>
  )
}
