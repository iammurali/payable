export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { getDefaultOrg } from '@/lib/org'
import { OnboardingForm } from '@/components/OnboardingForm'

export default async function OnboardingPage() {
  // Already set up — nothing to onboard.
  if (await getDefaultOrg()) redirect('/dashboard')
  return <OnboardingForm />
}
