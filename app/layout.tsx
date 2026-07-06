import type { Metadata } from 'next'
import './globals.css'
import { AppShell } from '@/components/layout/AppShell'
import { getDefaultOrg } from '@/lib/org'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Payable — Accounts Payable',
  description: 'Internal accounts-payable tracking',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Before the workspace exists, render bare so the onboarding screen is
  // full-screen (no nav to pages that would only bounce back to setup).
  const org = await getDefaultOrg()

  return (
    <html lang="en" className="h-full">
      <body className="h-full">
        {org ? <AppShell>{children}</AppShell> : children}
      </body>
    </html>
  )
}
