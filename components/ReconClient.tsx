'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { inr } from '@/lib/money'
import { ConfBadge } from '@/components/ui/ConfBadge'
import { labelFor, colorFor, slugifyCategory, DEBIT_CATEGORIES, CREDIT_CATEGORIES } from '@/lib/categories'
import { AIAnalysePanel } from '@/components/AIAnalysePanel'

// ─── Types (shared with the server page) ─────────────────────────────────────

export type MatchCard = {
  id: string
  date: string
  name: string
  ref: string
  amount: number
  suggestion: {
    type: 'invoice' | 'payment'
    invoiceNumber: string | null
    vendorName: string | null
    invoiceTotal: number | null
    confidence: 'high' | 'medium' | 'low'
    reason: string | null
  }
}

export type NeedsGroup = {
  key: string
  payeeId: string | null
  vendorId: string | null
  ruleConfirmed: boolean
  name: string
  sub: string | null
  suggestedCategory: string
  count: number
  total: number
  lastDate: string
  txns: { id: string; date: string; ref: string; description: string; amount: number; lowHint: string | null }[]
}

export type AutoRow = {
  key: string
  name: string
  category: string
  count: number
  total: number
}

export type ReconStats = {
  totalDebits: number
  resolvedDebits: number
  matchCount: number
  needsCount: number
  confirmedCount: number
  confirmedAmount: number
  ignoredCount: number
  creditCount: number
  creditAmount: number
}

export type OpenInvoiceOption = { id: string; label: string }
export type VendorOption = { id: string; name: string }

type ListedTxn = {
  id: string
  date: string
  description: string
  partyName: string | null
  partyUpiId: string | null
  amount: number
  direction: string
  matchState: string
  category: string | null
  categoryConfirmed: boolean
  payeeId: string | null
}

type PayeeRow = {
  id: string
  name: string
  upiId: string | null
  category: string | null
  categoryConfirmed: boolean
  vendorId: string | null
  vendorName: string | null
  txnCount: number
  total: number
  lastDate: string | null
}

// ─── Small shared bits ───────────────────────────────────────────────────────

const matchStateLabels: Record<string, { bg: string; color: string; label: string }> = {
  confirmed: { bg: 'var(--success-bg)', color: 'var(--success-text)', label: 'Confirmed' },
  suggested: { bg: 'var(--ext-review-bg)', color: 'var(--ext-review-color)', label: 'Suggested' },
  searching: { bg: 'var(--warning-bg)', color: 'var(--warning-text)', label: 'Searching' },
  unmatched: { bg: 'var(--chip-unpaid-bg)', color: 'var(--chip-unpaid-color)', label: 'Unmatched' },
  ignored: { bg: 'var(--chip-unpaid-bg)', color: 'var(--text-muted2)', label: 'Ignored' },
}

function CategoryChip({ category }: { category: string | null }) {
  if (!category) return null
  const s = colorFor(category)
  return (
    <span style={{ padding: '1px 7px', borderRadius: 99, fontSize: 11, fontWeight: 600, background: s.bg, color: s.color, whiteSpace: 'nowrap' }}>
      {labelFor(category)}
    </span>
  )
}

// Category dropdown with the org's custom categories and a "create your own"
// escape hatch (typed label is slugified into a new category key).
function CategorySelect({
  value,
  onChange,
  options,
  customs = [],
  disabled,
  placeholder,
  style,
}: {
  value: string
  onChange: (v: string) => void
  options: string[]
  customs?: string[]
  disabled?: boolean
  placeholder?: string
  style?: React.CSSProperties
}) {
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const known = new Set([...options, ...customs])

  if (adding) {
    const slug = slugifyCategory(newLabel)
    return (
      <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
        <input
          autoFocus
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && slug) { onChange(slug); setAdding(false) } if (e.key === 'Escape') setAdding(false) }}
          placeholder="New category name"
          style={{ padding: '4px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--brand)', background: 'var(--surface)', color: 'var(--text)', width: 140 }}
        />
        <button disabled={!slug} onClick={() => { onChange(slug); setAdding(false) }}
          style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 600, borderRadius: 6, border: 'none', background: 'var(--brand)', color: '#fff', cursor: slug ? 'pointer' : 'default', opacity: slug ? 1 : 0.5 }}>
          Add
        </button>
        <button onClick={() => setAdding(false)}
          style={{ padding: '4px 6px', fontSize: 11.5, borderRadius: 6, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
          ✕
        </button>
      </span>
    )
  }

  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => {
        if (e.target.value === '__new__') { setNewLabel(''); setAdding(true) }
        else onChange(e.target.value)
      }}
      style={{
        padding: '4px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--border)',
        background: 'var(--surface)', color: value ? 'var(--text)' : 'var(--text-muted)', cursor: 'pointer',
        ...style,
      }}
    >
      {placeholder && !value && <option value="">{placeholder}</option>}
      {value && !known.has(value) && <option value={value}>{labelFor(value)}</option>}
      {options.map((c) => (
        <option key={c} value={c}>{labelFor(c)}</option>
      ))}
      {customs.filter((c) => !options.includes(c)).map((c) => (
        <option key={c} value={c}>{labelFor(c)}</option>
      ))}
      <option value="__new__">＋ New category…</option>
    </select>
  )
}

function SearchableSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  allowNew,
  newText = "＋ Add...",
  onAddNew,
}: {
  value: string
  onChange: (v: string) => void
  options: { id: string; label: string }[]
  placeholder: string
  disabled?: boolean
  allowNew?: boolean
  newText?: string
  onAddNew?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  useEffect(() => {
    if (!open) return
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.searchable-select-container')) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [open])

  const filtered = options.filter(opt => 
    opt.label.toLowerCase().includes(search.toLowerCase())
  )

  const selectedOpt = options.find(opt => opt.id === value)

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation()

    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        setOpen(true)
        setSearch('')
        setHighlightedIndex(0)
        e.preventDefault()
      }
      return
    }

    if (e.key === 'ArrowDown') {
      const max = filtered.length + (allowNew ? 1 : 0) - 1
      setHighlightedIndex(prev => Math.min(prev + 1, max))
      e.preventDefault()
    } else if (e.key === 'ArrowUp') {
      setHighlightedIndex(prev => Math.max(prev - 1, 0))
      e.preventDefault()
    } else if (e.key === 'Enter') {
      const isNewOption = allowNew && highlightedIndex === filtered.length
      if (isNewOption) {
        if (onAddNew) onAddNew()
      } else if (filtered[highlightedIndex]) {
        onChange(filtered[highlightedIndex].id)
      }
      setOpen(false)
      e.preventDefault()
    } else if (e.key === 'Escape') {
      setOpen(false)
      e.preventDefault()
    }
  }

  return (
    <div className="searchable-select-container" style={{ position: 'relative', display: 'inline-block' }}>
      <div
        tabIndex={disabled ? undefined : 0}
        onClick={() => { if (!disabled) { setOpen(!open); setSearch(''); setHighlightedIndex(0) } }}
        onKeyDown={disabled ? undefined : handleKeyDown}
        style={{
          padding: '4px 8px',
          fontSize: 12,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          color: selectedOpt ? 'var(--text)' : 'var(--text-muted)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          minWidth: 155,
          maxWidth: 240,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6
        }}
      >
        <span>{selectedOpt ? selectedOpt.label : placeholder}</span>
        <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>▼</span>
      </div>

      {open && (
        <div style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          zIndex: 1000,
          marginTop: 4,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          minWidth: 260,
          maxWidth: 320,
          maxHeight: 280,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}>
          <input
            autoFocus
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setHighlightedIndex(0) }}
            onKeyDown={handleKeyDown}
            placeholder="Search..."
            style={{
              padding: '6px 10px',
              fontSize: 12,
              border: 'none',
              borderBottom: '1px solid var(--border)',
              outline: 'none',
              background: 'var(--surface2)',
              color: 'var(--text)',
              width: '100%'
            }}
          />
          <div style={{ overflowY: 'auto', flex: 1, padding: 4 }}>
            {filtered.length === 0 && !allowNew && (
              <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text-muted)' }}>No matches found</div>
            )}
            {filtered.map((opt, index) => {
              const isHighlighted = index === highlightedIndex
              const isSelected = opt.id === value
              return (
                <div
                  key={opt.id}
                  onClick={() => { onChange(opt.id); setOpen(false) }}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  style={{
                    padding: '6px 10px',
                    fontSize: 12,
                    borderRadius: 4,
                    background: isHighlighted ? 'var(--brand-tint)' : isSelected ? 'var(--surface2)' : 'transparent',
                    color: isHighlighted ? 'var(--brand)' : 'var(--text)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    textAlign: 'left'
                  }}
                >
                  {opt.label}
                </div>
              )
            })}
            {allowNew && (
              <div
                onClick={() => { if (onAddNew) onAddNew(); setOpen(false) }}
                onMouseEnter={() => setHighlightedIndex(filtered.length)}
                style={{
                  padding: '6px 10px',
                  fontSize: 12,
                  borderRadius: 4,
                  background: highlightedIndex === filtered.length ? 'var(--brand-tint)' : 'transparent',
                  color: 'var(--brand)',
                  cursor: 'pointer',
                  borderTop: '1px solid var(--border3)',
                  marginTop: 4,
                  fontWeight: 600,
                  textAlign: 'left'
                }}
              >
                {newText}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const sectionTitle: React.CSSProperties = {
  fontSize: 12.5, fontWeight: 700, color: 'var(--text-mid)', margin: '0 0 8px',
  display: 'flex', alignItems: 'center', gap: 8,
}

// ─── Lane A: suggested match card ────────────────────────────────────────────

function MatchCardRow({
  card,
  onConfirm,
  onReject,
  busy,
  isFocused,
  onMouseEnter,
}: {
  card: MatchCard
  onConfirm: () => void
  onReject: () => void
  busy: boolean
  isFocused?: boolean
  onMouseEnter?: () => void
}) {
  const s = card.suggestion
  const isPartial = s.type === 'invoice' && s.invoiceTotal !== null && card.amount < s.invoiceTotal
  return (
    <div
      onMouseEnter={onMouseEnter}
      style={{
        background: 'var(--surface)', borderRadius: 10,
        border: isFocused ? '1.5px solid var(--brand)' : '1px solid var(--border)',
        padding: '11px 14px',
        boxShadow: isFocused ? '0 4px 12px rgba(0,0,0,.08)' : '0 1px 2px rgba(0,0,0,.06)',
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', opacity: busy ? 0.6 : 1,
        transition: 'all 0.15s ease',
        cursor: 'pointer',
      }}
    >
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {card.name}
          <ConfBadge conf={s.confidence} />
          {isFocused && (
            <span style={{ fontSize: 10, background: 'var(--brand-tint)', color: 'var(--brand)', padding: '1px 5px', borderRadius: 4, fontWeight: 500 }}>
              Keyboard Focus
            </span>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{card.ref} · {card.date}</div>
        <div style={{ fontSize: 12, marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {s.type === 'payment' ? (
            <span style={{ color: 'var(--purple-text)', fontWeight: 600 }}>Recorded payment</span>
          ) : (
            <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{s.invoiceNumber}</span>
          )}
          {s.vendorName && <span style={{ color: 'var(--text-mid)' }}>· {s.vendorName}</span>}
          {s.reason && <span style={{ color: 'var(--text-muted)' }}>· {s.reason}</span>}
        </div>
      </div>
      <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>
        {inr(card.amount)}
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button onClick={onConfirm} disabled={busy}
          style={{ padding: '5px 12px', background: 'var(--success-bg)', color: 'var(--success-text)', border: '1px solid var(--success-border)', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
          {s.type === 'payment' ? 'Link payment' : isPartial ? 'Confirm partial' : 'Confirm'}
          {isFocused && <span style={{ marginLeft: 4, opacity: 0.7, fontSize: 10, fontWeight: 400 }}>[Enter]</span>}
        </button>
        <button onClick={onReject} disabled={busy}
          style={{ padding: '5px 12px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          Not this one
          {isFocused && <span style={{ marginLeft: 4, opacity: 0.7, fontSize: 10 }}>[Esc/r]</span>}
        </button>
      </div>
    </div>
  )
}

// ─── Lane B: needs-attention payee group ─────────────────────────────────────

function NeedsGroupRow({
  grp,
  openInvoices,
  vendors,
  customs,
  onSaveCategory,
  onMatchInvoice,
  onCreateVendor,
}: {
  grp: NeedsGroup
  openInvoices: OpenInvoiceOption[]
  vendors: VendorOption[]
  customs: string[]
  onSaveCategory: (grp: NeedsGroup, category: string, always: boolean, vendorId: string | null) => Promise<boolean>
  onMatchInvoice: (txnId: string, invoiceId: string) => Promise<void>
  onCreateVendor: (name: string) => Promise<VendorOption | null>
}) {
  const [category, setCategory] = useState(grp.suggestedCategory)
  const [always, setAlways] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const [pickInvoice, setPickInvoice] = useState('')
  const [vendorId, setVendorId] = useState(grp.vendorId ?? '')
  const [addingVendor, setAddingVendor] = useState(false)
  const [newVendorName, setNewVendorName] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'failed'>('idle')
  // Tracks the last value actually persisted to the server, so the UI can tell
  // the difference between "confirmed" and "edited since, not saved yet" —
  // without this, a picked-then-forgotten category silently looks saved.
  const [committed, setCommitted] = useState<{ category: string; vendorId: string; always: boolean } | null>(
    grp.ruleConfirmed ? { category: grp.suggestedCategory, vendorId: grp.vendorId ?? '', always: true } : null
  )

  const dirty = !committed || committed.category !== category || committed.vendorId !== vendorId || committed.always !== always
  const committedRuled = !!committed
  const showSavedPill = committedRuled && !dirty

  async function save() {
    if (busy) return
    setBusy(true)
    setSaveState('idle')
    try {
      const ok = await onSaveCategory(grp, category, always, vendorId || null)
      setSaveState(ok ? 'saved' : 'failed')
      if (ok) setCommitted({ category, vendorId, always })
      // Vendor-payment groups stay on screen until their payments are matched
      // to invoices — open the txn list so the next step is obvious.
      if (ok && category === 'vendor_payment') setExpanded(true)
    } finally { setBusy(false) }
  }

  async function createVendor() {
    if (!newVendorName.trim()) return
    setBusy(true)
    try {
      const v = await onCreateVendor(newVendorName.trim())
      if (v) { setVendorId(v.id); setAddingVendor(false) }
    } finally { setBusy(false) }
  }

  return (
    <div style={{
      background: 'var(--surface)', borderRadius: 10,
      border: `1px solid ${showSavedPill ? 'var(--success-border)' : dirty && committedRuled ? 'var(--brand-border)' : 'var(--warning-border)'}`,
      padding: '11px 14px', boxShadow: '0 1px 2px rgba(0,0,0,.06)', opacity: busy ? 0.6 : 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Collapse' : 'Expand'}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2, display: 'flex' }}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
            <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {grp.name}
            {showSavedPill && (
              <span style={{ padding: '1px 7px', borderRadius: 99, fontSize: 10.5, fontWeight: 600, background: 'var(--success-bg)', color: 'var(--success-text)', whiteSpace: 'nowrap' }}>
                ✓ rule saved
              </span>
            )}
            {dirty && committedRuled && (
              <span style={{ padding: '1px 7px', borderRadius: 99, fontSize: 10.5, fontWeight: 600, background: 'var(--brand-tint)', color: 'var(--brand)', whiteSpace: 'nowrap' }}>
                ● unsaved change
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
            {grp.sub ? grp.sub + ' · ' : ''}{grp.count} txn{grp.count !== 1 ? 's' : ''} · last {grp.lastDate}
            {showSavedPill && ' · awaiting invoice match'}
          </div>
        </div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>
          {inr(grp.total)}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <CategorySelect value={category} onChange={(v) => { setCategory(v); setSaveState('idle') }} options={DEBIT_CATEGORIES} customs={customs} disabled={busy} />
          {category === 'vendor_payment' && (
            addingVendor ? (
              <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                <input autoFocus value={newVendorName} onChange={(e) => setNewVendorName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') createVendor(); if (e.key === 'Escape') setAddingVendor(false) }}
                  placeholder="New vendor name"
                  style={{ padding: '4px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--brand)', background: 'var(--surface)', color: 'var(--text)', width: 150 }} />
                <button onClick={createVendor} disabled={!newVendorName.trim() || busy}
                  style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 600, borderRadius: 6, border: 'none', background: 'var(--brand)', color: '#fff', cursor: 'pointer' }}>
                  Add
                </button>
                <button onClick={() => setAddingVendor(false)}
                  style={{ padding: '4px 6px', fontSize: 11.5, borderRadius: 6, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                  ✕
                </button>
              </span>
            ) : (
              <SearchableSelect
                value={vendorId}
                disabled={busy}
                onChange={setVendorId}
                options={vendors.map((v) => ({ id: v.id, label: v.name }))}
                placeholder="Link vendor…"
                allowNew
                newText="＋ New vendor…"
                onAddNew={() => { setNewVendorName(grp.name); setAddingVendor(true) }}
              />
            )
          )}
          {grp.payeeId && (
            <label style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
              <input type="checkbox" checked={always} onChange={(e) => { setAlways(e.target.checked); setSaveState('idle') }} style={{ cursor: 'pointer' }} />
              Always
            </label>
          )}
          <button onClick={save} disabled={busy}
            style={{
              padding: '5px 12px', border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600,
              cursor: busy ? 'default' : 'pointer',
              background: showSavedPill ? 'var(--success-bg)' : 'var(--brand)',
              color: showSavedPill ? 'var(--success-text)' : '#fff',
            }}>
            {busy ? 'Saving…' : showSavedPill ? '✓ Saved' : committedRuled ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      {saveState === 'saved' && category === 'vendor_payment' && (
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--success-text)', background: 'var(--success-bg)', border: '1px solid var(--success-border)', borderRadius: 7, padding: '6px 10px' }}>
          Rule saved{always ? ' for all future statements' : ''}{vendorId ? ' and vendor linked' : ''}. Vendor payments stay here until each
          transaction is matched to an invoice below — that&apos;s what moves them into the vendor ledger.
        </div>
      )}
      {saveState === 'failed' && (
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--danger-text)', background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 7, padding: '6px 10px' }}>
          Could not save — please try again.
        </div>
      )}

      {expanded && (
        <div style={{ marginTop: 10, borderTop: '1px solid var(--border3)', paddingTop: 8 }}>
          {grp.txns.map((t) => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '5px 0 5px 24px', fontSize: 12, flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)', minWidth: 74 }}>{t.date}</span>
              <span style={{ flex: 1, color: 'var(--text-mid)', minWidth: 220, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, lineHeight: 1.5, wordBreak: 'break-all' }}>
                {t.description}
              </span>
              {t.lowHint && <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>maybe {t.lowHint}</span>}
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 600, color: 'var(--text)' }}>{inr(t.amount)}</span>
              {pickFor === t.id ? (
                <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <SearchableSelect
                    value={pickInvoice}
                    disabled={busy}
                    onChange={setPickInvoice}
                    options={openInvoices}
                    placeholder="Choose invoice…"
                  />
                  <button disabled={!pickInvoice || busy}
                    onClick={async () => { setBusy(true); try { await onMatchInvoice(t.id, pickInvoice) } finally { setBusy(false); setPickFor(null) } }}
                    style={{ padding: '3px 10px', background: 'var(--success-bg)', color: 'var(--success-text)', border: '1px solid var(--success-border)', borderRadius: 5, cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
                    Match
                  </button>
                  <button onClick={() => setPickFor(null)}
                    style={{ padding: '3px 8px', background: 'none', color: 'var(--text-muted)', border: 'none', cursor: 'pointer', fontSize: 11.5 }}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button onClick={() => { setPickFor(t.id); setPickInvoice('') }}
                  style={{ padding: '3px 10px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 5, cursor: 'pointer', fontSize: 11.5 }}>
                  Match invoice
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ReconClient({
  stats,
  matches,
  needsGroups,
  autoRows,
  openInvoices,
  vendors,
}: {
  stats: ReconStats
  matches: MatchCard[]
  needsGroups: NeedsGroup[]
  autoRows: AutoRow[]
  openInvoices: OpenInvoiceOption[]
  vendors: VendorOption[]
}) {
  const router = useRouter()
  const [tab, setTab] = useState<'review' | 'all' | 'payees'>('review')
  const [hiddenMatches, setHiddenMatches] = useState<Set<string>>(new Set())
  const [hiddenGroups, setHiddenGroups] = useState<Set<string>>(new Set())
  const [resolvedDelta, setResolvedDelta] = useState(0)
  const [matchLimit, setMatchLimit] = useState(30)
  const [needsLimit, setNeedsLimit] = useState(30)
  const [ruledLimit, setRuledLimit] = useState(30)
  const [autoOpen, setAutoOpen] = useState(false)
  const [ruledOpen, setRuledOpen] = useState(false)
  const [bulkLoading, setBulkLoading] = useState(false)
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set())
  const [bulkCategory, setBulkCategory] = useState<string>('')
  const [bulkConfirming, setBulkConfirming] = useState(false)
  const [customs, setCustoms] = useState<string[]>([])
  const [focusedMatchIndex, setFocusedMatchIndex] = useState<number | null>(null)
  // Vendors created inline, merged over the server list — never replaced by a
  // stale server prop, so a just-created vendor can't vanish from pickers.
  const [extraVendors, setExtraVendors] = useState<VendorOption[]>([])
  const vendorList = (() => {
    const known = new Set(vendors.map((v) => v.id))
    return [...vendors, ...extraVendors.filter((v) => !known.has(v.id))].sort((a, b) => a.name.localeCompare(b.name))
  })()

  useEffect(() => {
    fetch('/api/categories')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setCustoms(d.categories.filter((c: { builtin: boolean }) => !c.builtin).map((c: { key: string }) => c.key)) })
      .catch(() => {})
  }, [])

  const createVendor = useCallback(async (name: string): Promise<VendorOption | null> => {
    const res = await fetch('/api/vendors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    if (!res.ok) return null
    const data = await res.json()
    const v = { id: data.vendor?.id ?? data.id, name }
    if (!v.id) return null
    setExtraVendors((prev) => [...prev, v])
    return v
  }, [])

  // Server refresh delivered new props — local optimistic state is stale.
  useEffect(() => {
    setHiddenMatches(new Set())
    setHiddenGroups(new Set())
    setResolvedDelta(0)
    setSelectedGroups(new Set())
    setFocusedMatchIndex(null)
  }, [matches, needsGroups])

  const visibleMatches = matches.filter((m) => !hiddenMatches.has(m.id))
  const visibleNeeds = needsGroups.filter((g) => !hiddenGroups.has(g.key))
  const pendingNeeds = visibleNeeds.filter((g) => !g.ruleConfirmed)
  const ruledNeeds = visibleNeeds.filter((g) => g.ruleConfirmed)
  const selectedPending = pendingNeeds.filter((g) => selectedGroups.has(g.key))
  const selectedTotal = selectedPending.reduce((s, g) => s + g.total, 0)

  function toggleGroupSelected(key: string) {
    setSelectedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function confirmBulkCategory() {
    if (!bulkCategory || selectedPending.length === 0) return
    setBulkConfirming(true)
    try {
      for (const grp of selectedPending) {
        await saveGroupCategory(grp, bulkCategory, true, grp.vendorId ?? null)
      }
      setSelectedGroups(new Set())
      setBulkCategory('')
    } finally {
      setBulkConfirming(false)
    }
  }
  const resolved = Math.min(stats.resolvedDebits + resolvedDelta, stats.totalDebits)
  const pct = stats.totalDebits > 0 ? Math.round((resolved / stats.totalDebits) * 100) : 0

  async function confirmMatch(card: MatchCard) {
    const url = card.suggestion.type === 'payment'
      ? `/api/transactions/${card.id}/link-payment`
      : `/api/transactions/${card.id}/confirm`
    const res = await fetch(url, { method: 'POST' })
    if (res.ok) {
      setHiddenMatches((s) => new Set(s).add(card.id))
      setResolvedDelta((d) => d + 1)
      setFocusedMatchIndex((prev) => prev === null ? null : Math.min(prev, Math.max(0, visibleMatches.length - 2)))
      router.refresh()
    }
  }

  async function rejectMatch(card: MatchCard) {
    const res = await fetch(`/api/transactions/${card.id}/reject`, { method: 'POST' })
    if (res.ok) {
      setHiddenMatches((s) => new Set(s).add(card.id))
      setFocusedMatchIndex((prev) => prev === null ? null : Math.min(prev, Math.max(0, visibleMatches.length - 2)))
      router.refresh()
    }
  }

  useEffect(() => {
    if (tab !== 'review' || visibleMatches.length === 0) {
      setFocusedMatchIndex(null)
      return
    }

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement
      if (activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'SELECT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.hasAttribute('contenteditable')
      )) {
        return
      }

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        setFocusedMatchIndex((prev) => {
          if (prev === null) return 0
          return Math.min(prev + 1, visibleMatches.length - 1)
        })
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        setFocusedMatchIndex((prev) => {
          if (prev === null) return 0
          return Math.max(prev - 1, 0)
        })
      } else if (e.key === 'Enter') {
        if (focusedMatchIndex !== null && visibleMatches[focusedMatchIndex]) {
          e.preventDefault()
          confirmMatch(visibleMatches[focusedMatchIndex])
        }
      } else if (e.key === 'Escape' || e.key === 'r') {
        if (focusedMatchIndex !== null && visibleMatches[focusedMatchIndex]) {
          e.preventDefault()
          rejectMatch(visibleMatches[focusedMatchIndex])
        }
      }
    }

    document.addEventListener('keydown', handleGlobalKeyDown)
    return () => document.removeEventListener('keydown', handleGlobalKeyDown)
  }, [tab, visibleMatches, focusedMatchIndex])

  const saveGroupCategory = useCallback(async (grp: NeedsGroup, category: string, always: boolean, vendorId: string | null) => {
    // Vendor links live on the payee regardless of whether the category rule
    // is per-transaction or a durable payee rule.
    const vendorPatch = grp.payeeId && vendorId !== (grp.vendorId ?? null) ? { vendorId } : {}
    if (grp.payeeId && always) {
      const res = await fetch(`/api/payees/${grp.payeeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, ...vendorPatch }),
      })
      if (!res.ok) return false
    } else {
      for (const t of grp.txns) {
        const res = await fetch(`/api/transactions/${t.id}/category`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          // No payee to carry a vendor link — let the API provision one for
          // this single transaction so "link vendor" isn't a dead end.
          body: JSON.stringify({ category, applyToPayee: false, ...(grp.payeeId ? {} : { vendorId }) }),
        })
        if (!res.ok) return false
      }
      if (grp.payeeId && 'vendorId' in vendorPatch) {
        const res = await fetch(`/api/payees/${grp.payeeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(vendorPatch),
        })
        if (!res.ok) return false
      }
    }
    // Vendor payments aren't resolved by categorising — they still need an
    // invoice match to enter the ledger, so keep the group visible.
    if (category !== 'vendor_payment') {
      setHiddenGroups((s) => new Set(s).add(grp.key))
      setResolvedDelta((d) => d + grp.count)
    }
    router.refresh()
    return true
  }, [router])

  const matchInvoice = useCallback(async (txnId: string, invoiceId: string) => {
    const res = await fetch(`/api/transactions/${txnId}/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId }),
    })
    if (res.ok) {
      setResolvedDelta((d) => d + 1)
      router.refresh()
    }
  }, [router])

  async function confirmAllHigh() {
    setBulkLoading(true)
    const res = await fetch('/api/reconciliation/confirm-high', { method: 'POST' })
    if (res.ok) router.refresh()
    setBulkLoading(false)
  }

  const pendingHigh = visibleMatches.filter((m) => m.suggestion.confidence === 'high').length
  // What actually needs a human right now — excludes rows already categorised
  // and merely waiting on an invoice to show up, which can linger indefinitely
  // and shouldn't read as unfinished work.
  const needsReviewCount = visibleMatches.length + pendingNeeds.length

  const tabs = [
    { key: 'review' as const, label: `Review (${visibleMatches.length + visibleNeeds.length})` },
    { key: 'all' as const, label: 'All transactions' },
    { key: 'payees' as const, label: 'Payees & rules' },
  ]

  return (
    <div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--border)' }}>
        {tabs.map(({ key, label }) => (
          <button key={key} onClick={() => setTab(key)}
            style={{
              padding: '8px 16px', background: 'none', border: 'none',
              borderBottom: tab === key ? '2px solid var(--brand)' : '2px solid transparent',
              color: tab === key ? 'var(--brand)' : 'var(--text-muted)',
              fontWeight: tab === key ? 700 : 400, fontSize: 13, cursor: 'pointer', marginBottom: -1,
            }}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'review' && (
        <div>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, gap: 16, flexWrap: 'wrap',
            background: needsReviewCount === 0 ? 'var(--success-bg)' : 'var(--surface)',
            border: `1px solid ${needsReviewCount === 0 ? 'var(--success-border)' : 'var(--border)'}`,
            borderRadius: 12, padding: '16px 20px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
              {needsReviewCount === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 38, height: 38, borderRadius: '50%', background: 'var(--success-text)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>
                    <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8.5l3 3 7-7" stroke="var(--success-bg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--success-text)', lineHeight: 1.2 }}>All caught up</div>
                    <div style={{ fontSize: 12, color: 'var(--text-mid)', marginTop: 2 }}>Nothing needs your review right now</div>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', lineHeight: 1.2 }}>
                    {needsReviewCount.toLocaleString('en-IN')} {needsReviewCount === 1 ? 'item needs' : 'items need'} your review
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                    {visibleMatches.length > 0 && `${visibleMatches.length} match${visibleMatches.length !== 1 ? 'es' : ''} to confirm`}
                    {visibleMatches.length > 0 && pendingNeeds.length > 0 && ' · '}
                    {pendingNeeds.length > 0 && `${pendingNeeds.length} payee${pendingNeeds.length !== 1 ? 's' : ''} to categorise`}
                  </div>
                </div>
              )}
              <div style={{ borderLeft: '1px solid var(--border)', paddingLeft: 20, fontSize: 12.5, color: 'var(--text-mid)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontWeight: 600, color: 'var(--text)' }}>{pct}%</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>of all payments resolved</span>
                </div>
                <div style={{ marginTop: 6, height: 5, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', width: 160 }}>
                  <div style={{ height: '100%', borderRadius: 99, background: 'var(--success-text)', width: pct + '%', transition: 'width 0.3s' }} />
                </div>
              </div>
              <div style={{ borderLeft: '1px solid var(--border)', paddingLeft: 20, fontSize: 12.5, color: 'var(--text-mid)' }}>
                <div style={{ fontWeight: 600, color: 'var(--text)' }}>{inr(stats.creditAmount)}</div>
                <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>{stats.creditCount.toLocaleString('en-IN')} receipts in</div>
              </div>
            </div>
            {pendingHigh > 0 && (
              <button onClick={confirmAllHigh} disabled={bulkLoading}
                style={{ padding: '8px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 600, fontSize: 12.5, whiteSpace: 'nowrap' }}>
                {bulkLoading ? 'Confirming…' : `Confirm ${pendingHigh} high confidence`}
              </button>
            )}
          </div>

          {pendingNeeds.length > 0 && <AIAnalysePanel />}

          {visibleMatches.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <div style={{ ...sectionTitle, justifyContent: 'space-between' }}>
                <span>Invoice &amp; payment matches · {visibleMatches.length}</span>
                <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>
                  Shortcuts: <kbd style={{ background: 'var(--surface2)', padding: '2px 4px', borderRadius: 4, border: '1px solid var(--border)' }}>↑/↓</kbd> or <kbd style={{ background: 'var(--surface2)', padding: '2px 4px', borderRadius: 4, border: '1px solid var(--border)' }}>j/k</kbd> navigate · <kbd style={{ background: 'var(--surface2)', padding: '2px 4px', borderRadius: 4, border: '1px solid var(--border)' }}>Enter</kbd> confirm · <kbd style={{ background: 'var(--surface2)', padding: '2px 4px', borderRadius: 4, border: '1px solid var(--border)' }}>Esc/r</kbd> skip
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {visibleMatches.slice(0, matchLimit).map((card, index) => (
                  <MatchCardRow key={card.id} card={card} busy={false}
                    onConfirm={() => confirmMatch(card)} onReject={() => rejectMatch(card)}
                    isFocused={index === focusedMatchIndex}
                    onMouseEnter={() => setFocusedMatchIndex(index)} />
                ))}
              </div>
              {visibleMatches.length > matchLimit && (
                <button onClick={() => setMatchLimit((n) => n + 50)}
                  style={{ marginTop: 8, padding: '6px 14px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                  Show {Math.min(50, visibleMatches.length - matchLimit)} more
                </button>
              )}
            </div>
          )}

          {pendingNeeds.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <div style={sectionTitle}>Needs a category or invoice · {pendingNeeds.reduce((s, g) => s + g.count, 0)} txns across {pendingNeeds.length} payees</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pendingNeeds.slice(0, needsLimit).map((grp) => (
                  <div key={grp.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <input
                      type="checkbox"
                      checked={selectedGroups.has(grp.key)}
                      onChange={() => toggleGroupSelected(grp.key)}
                      style={{ marginTop: 15, cursor: 'pointer', flexShrink: 0 }}
                      aria-label={`Select ${grp.name} for bulk categorisation`}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <NeedsGroupRow grp={grp} openInvoices={openInvoices}
                        vendors={vendorList} customs={customs}
                        onSaveCategory={saveGroupCategory} onMatchInvoice={matchInvoice} onCreateVendor={createVendor} />
                    </div>
                  </div>
                ))}
              </div>
              {pendingNeeds.length > needsLimit && (
                <button onClick={() => setNeedsLimit((n) => n + 50)}
                  style={{ marginTop: 8, padding: '6px 14px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                  Show {Math.min(50, pendingNeeds.length - needsLimit)} more
                </button>
              )}
            </div>
          )}

          {ruledNeeds.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <button onClick={() => setRuledOpen(!ruledOpen)}
                style={{ ...sectionTitle, background: 'none', border: 'none', cursor: 'pointer', padding: 0, width: '100%' }}>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: ruledOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}>
                  <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Waiting on invoices · {ruledNeeds.reduce((s, g) => s + g.count, 0)} txns across {ruledNeeds.length} payees
                <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 11.5, marginLeft: 2 }}>— already categorised, not your action item</span>
              </button>
              {ruledOpen && (
                <>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: '6px 0 8px' }}>
                    Add their invoices (Upload Invoice) and match each payment to move it into the vendor ledger.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {ruledNeeds.slice(0, ruledLimit).map((grp) => (
                      <NeedsGroupRow key={grp.key} grp={grp} openInvoices={openInvoices}
                        vendors={vendorList} customs={customs}
                        onSaveCategory={saveGroupCategory} onMatchInvoice={matchInvoice} onCreateVendor={createVendor} />
                    ))}
                  </div>
                  {ruledNeeds.length > ruledLimit && (
                    <button onClick={() => setRuledLimit((n) => n + 50)}
                      style={{ marginTop: 8, padding: '6px 14px', background: 'var(--surface2)', color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                      Show {Math.min(50, ruledNeeds.length - ruledLimit)} more
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <div>
            <button onClick={() => setAutoOpen(!autoOpen)}
              style={{ ...sectionTitle, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ transform: autoOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Auto-resolved · {(stats.confirmedCount + stats.ignoredCount + autoRows.reduce((s, r) => s + r.count, 0)).toLocaleString('en-IN')} payments
            </button>
            {autoOpen && (
              <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginTop: 8 }}>
                {stats.confirmedCount > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderBottom: '1px solid var(--border3)', fontSize: 12.5 }}>
                    <span style={{ flex: 1, color: 'var(--text)' }}>Matched to invoices &amp; recorded payments</span>
                    <span style={{ padding: '1px 7px', borderRadius: 99, fontSize: 11, fontWeight: 600, background: 'var(--success-bg)', color: 'var(--success-text)' }}>Confirmed</span>
                    <span style={{ color: 'var(--text-muted)' }}>{stats.confirmedCount} txns</span>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', minWidth: 90, textAlign: 'right' }}>{inr(stats.confirmedAmount)}</span>
                  </div>
                )}
                {autoRows.map((row) => (
                  <div key={row.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderBottom: '1px solid var(--border3)', fontSize: 12.5 }}>
                    <span style={{ flex: 1, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
                    <CategoryChip category={row.category} />
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{row.count} txn{row.count !== 1 ? 's' : ''}</span>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', minWidth: 90, textAlign: 'right' }}>{inr(row.total)}</span>
                  </div>
                ))}
                {stats.ignoredCount > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', fontSize: 12.5 }}>
                    <span style={{ flex: 1, color: 'var(--text-muted)' }}>Ignored (legacy)</span>
                    <span style={{ color: 'var(--text-muted)' }}>{stats.ignoredCount} txns</span>
                  </div>
                )}
                {autoRows.length === 0 && stats.confirmedCount === 0 && stats.ignoredCount === 0 && (
                  <div style={{ padding: '18px 14px', fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center' }}>
                    Nothing auto-resolved yet — save category rules and future statements will resolve themselves.
                  </div>
                )}
              </div>
            )}
          </div>

          {selectedGroups.size > 0 && (
            <div
              style={{
                position: 'sticky', bottom: 16, marginTop: 18, background: 'var(--text)', color: 'var(--app-bg)',
                borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 14,
                boxShadow: '0 8px 24px rgba(0,0,0,.25)', flexWrap: 'wrap',
              }}
            >
              <span style={{ fontWeight: 600, fontSize: 13 }}>
                {selectedPending.length} selected
              </span>
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 600 }}>{inr(selectedTotal)}</span>
              <CategorySelect
                value={bulkCategory}
                onChange={setBulkCategory}
                options={DEBIT_CATEGORIES}
                customs={customs}
                placeholder="Categorise as…"
                style={{ padding: '6px 10px', borderRadius: 7, border: 'none', fontSize: 12.5 }}
              />
              <button
                onClick={confirmBulkCategory}
                disabled={!bulkCategory || bulkConfirming}
                style={{
                  marginLeft: 'auto', padding: '7px 16px', background: 'var(--surface)', color: 'var(--text)',
                  border: 'none', borderRadius: 7, fontWeight: 600, fontSize: 12.5,
                  cursor: !bulkCategory || bulkConfirming ? 'default' : 'pointer', opacity: !bulkCategory || bulkConfirming ? 0.6 : 1,
                }}
              >
                {bulkConfirming ? 'Confirming…' : bulkCategory ? `Confirm as ${labelFor(bulkCategory)}` : 'Confirm'}
              </button>
              <button
                onClick={() => setSelectedGroups(new Set())}
                style={{ background: 'none', border: 'none', color: 'var(--app-bg)', opacity: 0.7, fontSize: 12, cursor: 'pointer' }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'all' && <AllTransactionsTab customs={customs} />}
      {tab === 'payees' && <PayeesTab vendors={vendorList} customs={customs} />}
    </div>
  )
}

// ─── All transactions tab ─────────────────────────────────────────────────────

function AllTransactionsTab({ customs }: { customs: string[] }) {
  const [txns, setTxns] = useState<ListedTxn[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [direction, setDirection] = useState('')
  const [state, setState] = useState('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (p: number, dir: string, st: string, query: string) => {
    setLoading(true)
    const params = new URLSearchParams()
    if (dir) params.set('direction', dir)
    if (st) params.set('state', st)
    if (query) params.set('q', query)
    params.set('page', String(p))
    const res = await fetch('/api/reconciliation?' + params.toString())
    if (res.ok) {
      const data = await res.json()
      setTxns(data.transactions)
      setTotal(data.total)
      setPage(data.page)
      setPageSize(data.pageSize ?? 50)
    }
    setLoading(false)
  }, [])

  useEffect(() => { load(1, direction, state, q) }, [load, direction, state]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => load(1, direction, state, q), 300)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  async function setCategory(txn: ListedTxn, category: string) {
    const res = await fetch(`/api/transactions/${txn.id}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, applyToPayee: false }),
    })
    if (res.ok) {
      setTxns((prev) => prev.map((t) => t.id === txn.id ? { ...t, category, categoryConfirmed: true } : t))
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const inputStyle: React.CSSProperties = {
    padding: '6px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--border)',
    background: 'var(--surface)', color: 'var(--text)',
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="search" placeholder="Search description or payee…" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ ...inputStyle, flex: 1, minWidth: 200, maxWidth: 340 }} />
        <select value={direction} onChange={(e) => setDirection(e.target.value)} style={inputStyle}>
          <option value="">In &amp; out</option>
          <option value="debit">Money out</option>
          <option value="credit">Money in</option>
        </select>
        <select value={state} onChange={(e) => setState(e.target.value)} style={inputStyle}>
          <option value="">Any state</option>
          <option value="confirmed">Confirmed</option>
          <option value="suggested">Suggested</option>
          <option value="searching">Searching</option>
          <option value="unmatched">Unmatched</option>
          <option value="ignored">Ignored</option>
        </select>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{total.toLocaleString('en-IN')} transactions</span>
      </div>

      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                {['Date', 'Payee / description', 'Category', 'Amount', 'State'].map((h, i) => (
                  <th key={h} style={{ padding: '8px 14px', textAlign: i === 3 ? 'right' : 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {txns.map((t) => {
                const stateStyle = matchStateLabels[t.matchState] ?? matchStateLabels.unmatched
                const opts = t.direction === 'credit' ? CREDIT_CATEGORIES : DEBIT_CATEGORIES
                return (
                  <tr key={t.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                    <td style={{ padding: '8px 14px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{t.date}</td>
                    <td style={{ padding: '8px 14px', fontSize: 12.5, color: 'var(--text)', maxWidth: 320 }}>
                      <div style={{ fontWeight: t.partyName ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.partyName ?? t.description}
                      </div>
                      {t.partyName && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.partyUpiId ?? t.description}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '8px 14px' }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <CategorySelect value={t.category ?? 'other'} options={opts} customs={customs} onChange={(c) => setCategory(t, c)} />
                        {!t.categoryConfirmed && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>auto</span>}
                      </div>
                    </td>
                    <td style={{ padding: '8px 14px', textAlign: 'right', fontFamily: "'IBM Plex Mono', monospace", fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', color: t.direction === 'credit' ? 'var(--success-text)' : 'var(--text)' }}>
                      {t.direction === 'credit' ? '+' : ''}{inr(t.amount)}
                    </td>
                    <td style={{ padding: '8px 14px' }}>
                      <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 600, background: stateStyle.bg, color: stateStyle.color, whiteSpace: 'nowrap' }}>{stateStyle.label}</span>
                    </td>
                  </tr>
                )
              })}
              {txns.length === 0 && !loading && (
                <tr><td colSpan={5} style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>No transactions match.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', borderTop: '1px solid var(--border3)' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Page {page} of {totalPages}{loading ? ' · loading…' : ''}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button disabled={page <= 1 || loading} onClick={() => load(page - 1, direction, state, q)}
              style={{ padding: '4px 12px', fontSize: 12, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', color: 'var(--text-mid)' }}>Prev</button>
            <button disabled={page >= totalPages || loading} onClick={() => load(page + 1, direction, state, q)}
              style={{ padding: '4px 12px', fontSize: 12, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', color: 'var(--text-mid)' }}>Next</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Payees & rules tab ───────────────────────────────────────────────────────

function PayeesTab({ vendors, customs }: { vendors: VendorOption[]; customs: string[] }) {
  const [payees, setPayees] = useState<PayeeRow[]>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (query: string) => {
    setLoading(true)
    const res = await fetch('/api/payees' + (query ? `?q=${encodeURIComponent(query)}` : ''))
    if (res.ok) setPayees((await res.json()).payees)
    setLoading(false)
  }, [])

  useEffect(() => { load('') }, [load])
  useEffect(() => {
    const t = setTimeout(() => load(q), 300)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  async function update(p: PayeeRow, patch: { category?: string; vendorId?: string | null }) {
    const res = await fetch(`/api/payees/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (res.ok) {
      setPayees((prev) => prev.map((row) => row.id === p.id
        ? {
            ...row,
            ...(patch.category !== undefined ? { category: patch.category, categoryConfirmed: true } : {}),
            ...(patch.vendorId !== undefined ? { vendorId: patch.vendorId, vendorName: vendors.find((v) => v.id === patch.vendorId)?.name ?? null } : {}),
          }
        : row))
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="search" placeholder="Search payees…" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ padding: '6px 10px', fontSize: 12.5, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', flex: 1, minWidth: 200, maxWidth: 340 }} />
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Rules apply automatically to future statements{loading ? ' · loading…' : ''}
        </span>
      </div>

      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--surface2)' }}>
                {['Payee', 'Category rule', 'Vendor', 'Txns', 'Total paid', 'Last paid'].map((h, i) => (
                  <th key={h} style={{ padding: '8px 14px', textAlign: i === 3 || i === 4 ? 'right' : 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border3)', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {payees.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid var(--border3)' }}>
                  <td style={{ padding: '9px 14px', maxWidth: 260 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                    {p.upiId && <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.upiId}</div>}
                  </td>
                  <td style={{ padding: '9px 14px' }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <CategorySelect value={p.category ?? 'other'} options={DEBIT_CATEGORIES} customs={customs} onChange={(c) => update(p, { category: c })} />
                      {!p.categoryConfirmed && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>auto</span>}
                    </div>
                  </td>
                  <td style={{ padding: '9px 14px' }}>
                    {(p.category === 'vendor_payment' || p.vendorId) ? (
                      <SearchableSelect
                        value={p.vendorId ?? ''}
                        onChange={(val) => update(p, { vendorId: val || null })}
                        options={vendors.map((v) => ({ id: v.id, label: v.name }))}
                        placeholder="Link vendor…"
                      />
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td style={{ padding: '9px 14px', textAlign: 'right', fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: 'var(--text-mid)' }}>{p.txnCount}</td>
                  <td style={{ padding: '9px 14px', textAlign: 'right', fontFamily: "'IBM Plex Mono', monospace", fontSize: 12.5, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>{inr(p.total)}</td>
                  <td style={{ padding: '9px 14px', fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{p.lastDate ?? '—'}</td>
                </tr>
              ))}
              {payees.length === 0 && !loading && (
                <tr><td colSpan={6} style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>No payees found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
