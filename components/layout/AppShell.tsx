'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'

function useDarkMode() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const saved = localStorage.getItem('theme')
    const isDark = saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)
    setDark(isDark)
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  }, [])
  function toggle() {
    const next = !dark
    setDark(next)
    document.documentElement.dataset.theme = next ? 'dark' : 'light'
    localStorage.setItem('theme', next ? 'dark' : 'light')
  }
  return { dark, toggle }
}

const navItems = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <rect x="1" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity=".8" />
        <rect x="9" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity=".8" />
        <rect x="1" y="9" width="6" height="6" rx="1.5" fill="currentColor" opacity=".8" />
        <rect x="9" y="9" width="6" height="6" rx="1.5" fill="currentColor" opacity=".8" />
      </svg>
    ),
  },
  {
    href: '/invoices',
    label: 'Invoices',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <rect x="2" y="1" width="12" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        <line x1="5" y1="5" x2="11" y2="5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="5" y1="8" x2="11" y2="8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="5" y1="11" x2="8" y2="11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: '/vendors',
    label: 'Vendors',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <circle cx="8" cy="5" r="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M2 14c0-3.314 2.686-5 6-5s6 1.686 6 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: '/extractions',
    label: 'Bill Queue',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <path d="M2 4h12M2 8h8M2 12h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="13" cy="11.5" r="2.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M12.2 11.5l.6.6 1.2-1.1" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: '/reconciliation',
    label: 'Bank Reconciliation',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <rect x="1" y="3" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        <line x1="1" y1="7" x2="15" y2="7" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="4.5" cy="10.5" r="1" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: '/cashflow',
    label: 'Cash Flow',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <path d="M1 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="2.5" y="8" width="2.5" height="4" rx="0.75" fill="currentColor" opacity=".8" />
        <rect x="6.75" y="5" width="2.5" height="7" rx="0.75" fill="currentColor" opacity=".8" />
        <rect x="11" y="2" width="2.5" height="10" rx="0.75" fill="currentColor" opacity=".8" />
      </svg>
    ),
  },
  {
    href: '/finance',
    label: 'Finance Overview',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.5v7M10 6.2c0-.9-.9-1.5-2-1.5s-2 .6-2 1.5c0 2 4 1 4 3 0 .9-.9 1.5-2 1.5s-2-.6-2-1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: '/audit',
    label: 'Audit Trail',
    icon: (
      <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
        <path d="M2 4h12M2 8h8M2 12h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="13" cy="11.5" r="2.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M13 10.3v1.3l.9.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
]

export function AppShell({
  children,
  viewerRole = 'owner',
}: {
  children: React.ReactNode
  viewerRole?: 'owner' | 'accountant' | 'auditor'
}) {
  const [collapsed, setCollapsed] = useState(false)
  const pathname = usePathname()
  const { dark, toggle } = useDarkMode()

  useEffect(() => {
    function onResize() { if (window.innerWidth < 768) setCollapsed(true) }
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div className="flex h-full" style={{ background: 'var(--app-bg)' }}>
      <aside
        className={`sidebar${collapsed ? ' collapsed' : ''}`}
        style={{
          background: 'var(--surface)',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: collapsed ? '14px 12px' : '14px 16px',
            borderBottom: '1px solid var(--border3)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 26,
              height: 26,
              background: 'linear-gradient(155deg, var(--brand), var(--brand-deep))',
              borderRadius: 7,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: 700,
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            P
          </div>
          {!collapsed && (
            <span style={{ fontWeight: 600, color: 'var(--text)', fontSize: 13, whiteSpace: 'nowrap' }}>
              Payable
            </span>
          )}
        </div>

        {!collapsed && (
          <div style={{ padding: '12px 12px 8px' }}>
            <Link
              href="/upload"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                background: 'var(--brand)',
                color: '#fff',
                borderRadius: 8,
                padding: '7px 12px',
                fontWeight: 600,
                fontSize: 12.5,
                textDecoration: 'none',
                justifyContent: 'center',
              }}
            >
              <svg width="13" height="13" fill="none" viewBox="0 0 13 13">
                <path d="M6.5 1v8M3 4.5l3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M1 10h11v2H1z" fill="currentColor" opacity=".3" />
              </svg>
              Upload Invoice
            </Link>
          </div>
        )}

        <nav style={{ flex: 1, padding: collapsed ? '8px 6px' : '8px 8px' }}>
          {navItems.map((item) => {
            const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: collapsed ? '8px 10px' : '8px 10px',
                  borderRadius: 8,
                  marginBottom: 2,
                  color: active ? 'var(--brand-deep)' : 'var(--text-mid)',
                  background: active ? 'var(--brand-tint)' : 'transparent',
                  fontWeight: active ? 600 : 500,
                  fontSize: 13,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  transition: 'background 0.1s, color 0.1s',
                }}
              >
                <span style={{ flexShrink: 0 }}>{item.icon}</span>
                {!collapsed && item.label}
              </Link>
            )
          })}
        </nav>

        <div style={{ padding: collapsed ? '8px 6px' : '8px 8px', borderTop: '1px solid var(--border3)' }}>
          <Link
            href="/company"
            title={collapsed ? 'Company Account' : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '8px 10px',
              borderRadius: 8,
              marginBottom: 4,
              color: pathname === '/company' ? 'var(--brand-deep)' : 'var(--text-mid)',
              background: pathname === '/company' ? 'var(--brand-tint)' : 'transparent',
              fontWeight: pathname === '/company' ? 600 : 500,
              fontSize: 13,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            <svg width="16" height="16" fill="none" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
              <rect x="1" y="4" width="14" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
              <path d="M4 4V3a4 4 0 0 1 8 0v1" stroke="currentColor" strokeWidth="1.5" />
              <rect x="6" y="8" width="4" height="2.5" rx="0.75" fill="currentColor" opacity=".6" />
            </svg>
            {!collapsed && 'Company Account'}
          </Link>

          <button
            onClick={() => setCollapsed(!collapsed)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '8px 10px',
              borderRadius: 7,
              color: 'var(--text-muted)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              width: '100%',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            <svg
              width="16"
              height="16"
              fill="none"
              viewBox="0 0 16 16"
              style={{ flexShrink: 0, transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.18s' }}
            >
              <path d="M10 4L6 8l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            height: 52,
            background: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            padding: '0 20px',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, maxWidth: 440 }}>
            <div style={{ position: 'relative' }}>
              <svg
                width="14"
                height="14"
                fill="none"
                viewBox="0 0 14 14"
                style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              >
                <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.4" />
                <path d="M9.5 9.5L12.5 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                placeholder="Search invoices, vendors…"
                style={{
                  width: '100%',
                  padding: '6px 10px 6px 30px',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  background: 'var(--surface2)',
                  color: 'var(--text)',
                  fontSize: 12.5,
                  outline: 'none',
                }}
              />
            </div>
          </div>

          <button
            onClick={toggle}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            style={{
              width: 32,
              height: 32,
              borderRadius: 7,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: 'var(--text-mid)',
            }}
          >
            {dark ? (
              <svg width="15" height="15" fill="none" viewBox="0 0 15 15">
                <circle cx="7.5" cy="7.5" r="3" stroke="currentColor" strokeWidth="1.3" />
                <path d="M7.5 1v1.5M7.5 12.5V14M1 7.5h1.5M12.5 7.5H14M3.1 3.1l1.05 1.05M10.85 10.85l1.05 1.05M3.1 11.9l1.05-1.05M10.85 4.15l1.05-1.05" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="14" height="14" fill="none" viewBox="0 0 14 14">
                <path d="M12 8.5A5.5 5.5 0 0 1 5.5 2a5.5 5.5 0 1 0 6.5 6.5z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: 'var(--brand-tint2)',
                color: 'var(--brand)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 11,
              }}
            >
              AR
            </div>
            <div className="user-meta" style={{ lineHeight: 1.3 }}>
              <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--text)' }}>Asha Rao</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Finance Ops</div>
            </div>
          </div>
        </header>

        {viewerRole === 'auditor' && (
          <div
            style={{
              padding: '7px 20px', background: 'var(--warning-bg)', borderBottom: '1px solid var(--warning-border)',
              color: 'var(--warning-text)', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7,
              flexShrink: 0,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--warning-text)' }} />
            Auditor mode — read-only. Switch modes in Company Account to make changes.
          </div>
        )}

        <main style={{ flex: 1, overflowY: 'auto' }}>{children}</main>
      </div>
    </div>
  )
}
