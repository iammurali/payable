export type StatusType = 'pending_review' | 'unpaid' | 'partially_paid' | 'overdue' | 'paid'

const config: Record<StatusType, { bg: string; color: string; dot: string; label: string }> = {
  paid: { bg: '#e9f6ee', color: '#2a7a48', dot: '#2a7a48', label: 'Paid' },
  unpaid: { bg: '#f1f2f5', color: '#646b75', dot: '#9aa0aa', label: 'Unpaid' },
  overdue: { bg: '#fcecec', color: '#b3322b', dot: '#b3322b', label: 'Overdue' },
  partially_paid: { bg: '#f1edfb', color: '#6b4bc4', dot: '#6b4bc4', label: 'Partial' },
  pending_review: { bg: '#fdf2e3', color: '#9a6212', dot: '#9a6212', label: 'Pending' },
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
