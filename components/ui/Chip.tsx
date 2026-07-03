export type StatusType = 'pending_review' | 'unpaid' | 'partially_paid' | 'overdue' | 'paid'

const config: Record<StatusType, { bg: string; color: string; dot: string; label: string }> = {
  paid:           { bg: 'var(--chip-paid-bg)',     color: 'var(--chip-paid-color)',     dot: 'var(--chip-paid-color)',     label: 'Paid' },
  unpaid:         { bg: 'var(--chip-unpaid-bg)',   color: 'var(--chip-unpaid-color)',   dot: 'var(--chip-unpaid-dot)',     label: 'Unpaid' },
  overdue:        { bg: 'var(--chip-overdue-bg)',  color: 'var(--chip-overdue-color)',  dot: 'var(--chip-overdue-color)',  label: 'Overdue' },
  partially_paid: { bg: 'var(--chip-partial-bg)',  color: 'var(--chip-partial-color)',  dot: 'var(--chip-partial-color)',  label: 'Partial' },
  pending_review: { bg: 'var(--chip-pending-bg)',  color: 'var(--chip-pending-color)',  dot: 'var(--chip-pending-color)',  label: 'Pending' },
}

export function Chip({ status }: { status: StatusType }) {
  const c = config[status]
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '2px 8px',
        borderRadius: 99,
        background: c.bg,
        color: c.color,
        fontSize: 11.5,
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: c.dot,
          flexShrink: 0,
        }}
      />
      {c.label}
    </span>
  )
}
