type Confidence = 'high' | 'medium' | 'low'

const config: Record<Confidence, { bg: string; color: string; label: string }> = {
  high: { bg: '#e9f6ee', color: '#2a7a48', label: 'High' },
  medium: { bg: '#fdf2e3', color: '#9a6212', label: 'Med' },
  low: { bg: '#f1f2f5', color: '#646b75', label: 'Low' },
}

export function ConfBadge({ conf }: { conf: Confidence }) {
  const c = config[conf]
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 7px',
        borderRadius: 99,
        background: c.bg,
        color: c.color,
        fontSize: 11,
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      {c.label}
    </span>
  )
}
