type Confidence = 'high' | 'medium' | 'low'

const config: Record<Confidence, { bg: string; color: string; label: string }> = {
  high:   { bg: 'var(--chip-paid-bg)',    color: 'var(--chip-paid-color)',    label: 'High' },
  medium: { bg: 'var(--chip-pending-bg)', color: 'var(--chip-pending-color)', label: 'Med' },
  low:    { bg: 'var(--chip-unpaid-bg)',  color: 'var(--chip-unpaid-color)',  label: 'Low' },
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
