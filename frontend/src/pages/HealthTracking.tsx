import { HeartPulse } from 'lucide-react'
import { HealthTrackingPanel, NutrientAlertsPanel } from '../components/health/HealthTrackingPanel'
import { MicronutrientSummaryPanel } from '../components/health/MicronutrientSummaryPanel'

export default function HealthTracking() {
  return (
    <main aria-labelledby="health-page-title" className="min-w-0 space-y-6">
      <header className="flex min-w-0 items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-card bg-accent-soft text-ink">
          <HeartPulse aria-hidden="true" className="size-6" />
        </span>
        <div className="min-w-0">
          <h1 id="health-page-title" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Your health progress</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Track weight, BMI, exercise, and water intake.</p>
        </div>
      </header>
      <HealthTrackingPanel />
      <MicronutrientSummaryPanel date={new Date().toISOString().slice(0, 10)} timezone={Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'} />
      <NutrientAlertsPanel />
    </main>
  )
}
