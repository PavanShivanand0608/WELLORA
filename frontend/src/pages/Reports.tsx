import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, FileDown, Printer } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useSettings } from '../context/SettingsContext'
import { useHealthAssessment } from '../hooks/useHealthAssessment'
import { Button, Card } from '../components/ui'
import {
  fetchPostgresBodyMetricHistory,
  fetchPostgresExerciseLogs,
  fetchPostgresWaterIntake,
  type PostgresBodyMetric,
  type PostgresExerciseLog,
  type PostgresWaterIntake,
} from '../api/postgres'
import {
  fetchSmartMealAnalytics,
  fetchSmartMeals,
  type SmartMealRecord,
} from '../api/smartMeals'
import { resolveEffectiveTargets } from '../lib/dashboardNutrition'
import { aggregatePeriodNutrients, resolveLatestWeightAndBmi } from '../lib/reportSummary'
import { summarizeSmartNutrition } from '../lib/smartNutrition'
import { formatDateKey, getDateKeyInTimezone, getDateTimeBoundsInTimezone, shiftDateKey } from '../lib/date'

type ReportRange = '7' | '30' | '90' | '180' | 'custom'
type PageResult<T> = { rows: T[]; totalPages: number }
const PAGE_SIZE = 100
const MAX_REPORT_PAGES = 20

async function readAllPages<T>(
  first: PageResult<T>,
  loadPage: (page: number) => Promise<PageResult<T>>,
): Promise<{ rows: T[]; complete: boolean }> {
  const pagesToRead = Math.min(first.totalPages, MAX_REPORT_PAGES)
  const rest = await Promise.all(Array.from({ length: Math.max(0, pagesToRead - 1) }, (_, index) => loadPage(index + 2)))
  return { rows: [first.rows, ...rest.map((page) => page.rows)].flat(), complete: first.totalPages <= MAX_REPORT_PAGES }
}

function dateBounds(startDate: string, endDate: string, timezone: string) {
  return {
    startDate: getDateTimeBoundsInTimezone(startDate, timezone).startDate,
    endDate: getDateTimeBoundsInTimezone(endDate, timezone).endDate,
  }
}

function formatNumber(value: number | null | undefined, suffix = '', emptyLabel = 'Not available'): string {
  return value == null || !Number.isFinite(value) ? emptyLabel : `${new Intl.NumberFormat().format(Number(value.toFixed(1)))}${suffix}`
}

function formatInstant(value: string, timezone: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(date)
    : 'Date unavailable'
}

function reportStatus(isLoading: boolean, error: unknown, count: number | undefined): string {
  if (isLoading) return 'Loading…'
  if (error) return 'Unavailable'
  return `${count ?? 0} ${count === 1 ? 'record' : 'records'}`
}

function unavailableMessage(error: unknown): string {
  if (error instanceof Error && 'response' in error) {
    const status = (error as Error & { response?: { status?: number } }).response?.status
    if (status === 503) return 'Food and health history is temporarily unavailable. Please try again.'
  }
  return error instanceof Error ? error.message : 'This section could not be loaded right now.'
}

function ReportSection({
  title,
  error,
  isLoading,
  count,
  incomplete = false,
  children,
}: {
  title: string
  error: unknown
  isLoading: boolean
  count?: number
  incomplete?: boolean
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {count !== undefined ? (
          <p className="text-xs text-muted">
            {reportStatus(isLoading, error, count)}{incomplete ? ' · first 2,000 records shown' : ''}
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="status" className="rounded-tile border border-line bg-cream/70 p-4 text-sm text-muted">
          {unavailableMessage(error)}
        </p>
      ) : isLoading ? (
        <p role="status" className="rounded-tile bg-cream/70 p-4 text-sm text-muted">
          Loading records…
        </p>
      ) : children}
    </section>
  )
}

export default function Reports() {
  const { user } = useAuth()
  const { settings, isLoading: settingsLoading, error: settingsError } = useSettings()
  const healthAssessmentQuery = useHealthAssessment()
  const timezone = settings.applicationPreferences.timezone || 'UTC'
  const [range, setRange] = useState<ReportRange>('7')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [generatedAt] = useState(() => new Date())
  const today = useMemo(() => getDateKeyInTimezone(generatedAt, timezone), [generatedAt, timezone])
  const period = useMemo(() => {
    const endDate = range === 'custom' ? customEnd : today
    const startDate = range === 'custom'
      ? customStart
      : shiftDateKey(today, -(Number(range) - 1))
    const valid = Boolean(startDate && endDate && startDate <= endDate)
    return { startDate, endDate, valid }
  }, [customEnd, customStart, range, today])
  const customRangeTooLong = range === 'custom' && period.valid &&
    Date.parse(`${period.endDate}T00:00:00Z`) - Date.parse(`${period.startDate}T00:00:00Z`) > 365 * 24 * 60 * 60 * 1000
  const bounds = useMemo(() => period.valid ? dateBounds(period.startDate, period.endDate, timezone) : null, [period, timezone])
  const enabled = Boolean(user && bounds && !customRangeTooLong && !settingsLoading && !settingsError)

  const smartAnalytics = useQuery({
    queryKey: ['smart-meal-analytics', user?.id, 'reports', bounds, timezone],
    queryFn: () => fetchSmartMealAnalytics({ startDate: bounds!.startDate, endDate: bounds!.endDate, timezone }),
    enabled,
    staleTime: 20_000,
  })
  const smartMeals = useQuery({
    queryKey: ['smart-meal-groups', user?.id, 'reports', bounds],
    queryFn: async () => {
      const filters = { startDate: bounds!.startDate, endDate: bounds!.endDate, limit: PAGE_SIZE }
      const first = await fetchSmartMeals({ ...filters, page: 1 })
      return readAllPages<SmartMealRecord>(
        { rows: first.meals, totalPages: first.pagination.totalPages },
        async (page) => {
          const next = await fetchSmartMeals({ ...filters, page })
          return { rows: next.meals, totalPages: next.pagination.totalPages }
        },
      )
    },
    enabled,
    staleTime: 20_000,
  })
  const exercise = useQuery({
    queryKey: ['postgres-health', user?.id, 'reports-exercise', bounds],
    queryFn: async () => {
      const filters = { ...bounds!, page: 1, limit: PAGE_SIZE, sort: 'asc' as const }
      const first = await fetchPostgresExerciseLogs(filters)
      return readAllPages<PostgresExerciseLog>(
        { rows: first.rows, totalPages: first.pagination.totalPages },
        async (page) => {
          const next = await fetchPostgresExerciseLogs({ ...filters, page })
          return { rows: next.rows, totalPages: next.pagination.totalPages }
        },
      )
    },
    enabled,
    staleTime: 20_000,
  })
  const metrics = useQuery({
    queryKey: ['postgres-health', user?.id, 'reports-metrics', bounds],
    queryFn: () => fetchPostgresBodyMetricHistory(bounds!),
    enabled,
    staleTime: 20_000,
  })
  const water = useQuery({
    queryKey: ['postgres-health', user?.id, 'reports-water', bounds],
    queryFn: () => fetchPostgresWaterIntake({ ...bounds!, page: 1, limit: 100, sort: 'desc' }),
    enabled,
    staleTime: 20_000,
  })

  const customDateError = range === 'custom' && (!customStart || !customEnd)
    ? 'Choose both a start date and an end date.'
    : range === 'custom' && customStart > customEnd
      ? 'Start date must be on or before the end date.'
      : customRangeTooLong
        ? 'Choose a report range of one year or less.'
        : undefined
  const userName = settings.profile.fullName || user?.fullName || 'WELLORA member'
  const dailyRows = smartAnalytics.data?.daily ?? []
  const mealRows = smartMeals.data?.rows ?? []
  const assessment = healthAssessmentQuery.data
  const effectiveTargets = useMemo(
    () => resolveEffectiveTargets(settings.goals, assessment?.estimate),
    [settings.goals, assessment?.estimate],
  )
  const latestBody = useMemo(
    () => resolveLatestWeightAndBmi(metrics.data?.rows, assessment),
    [metrics.data?.rows, assessment],
  )
  const periodNutrients = useMemo(() => aggregatePeriodNutrients(mealRows), [mealRows])
  const totalExerciseMinutes = useMemo(
    () => (exercise.data?.rows ?? []).reduce((sum, item) => sum + item.durationMin, 0),
    [exercise.data?.rows],
  )
  const totalWaterMl = water.data?.totalAmountMl ?? 0
  const provenance = smartAnalytics.data?.summary.provenance

  const goalLabel = assessment?.assessment.goalType === 'LOSE'
    ? 'Weight loss'
    : assessment?.assessment.goalType === 'GAIN'
      ? 'Weight gain'
      : assessment?.assessment.goalType === 'MAINTAIN'
        ? 'Maintenance'
        : 'Not set'

  const foodStyleLabel = assessment?.foodPreferences.foodStyle
    ? assessment.foodPreferences.foodStyle.replaceAll('_', ' ').toLowerCase()
    : 'Not set'

  return (
    <main className="wellora-print-report min-w-0 space-y-6 sm:space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-ink sm:text-4xl">Reports</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
            Comprehensive summary of your personal profile, assessment targets, meals, nutrients, weight, exercise, and water intake.
          </p>
        </div>
        <Button className="wellora-print-hide min-h-11 self-start sm:self-auto" icon={Printer} onClick={() => window.print()} variant="dark">
          Print / Save as PDF
        </Button>
      </header>

      <Card className="wellora-print-hide">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <label className="grid gap-2 text-sm font-medium text-ink">
            <span>Date range</span>
            <select value={range} onChange={(event) => setRange(event.target.value as ReportRange)} className="min-h-12 rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="180">Last 6 months</option><option value="custom">Custom dates</option>
            </select>
          </label>
          {range === 'custom' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-2 text-sm font-medium text-ink"><span>From</span><input aria-label="Report start date" type="date" value={customStart} max={customEnd || today} onChange={(event) => setCustomStart(event.target.value)} className="min-h-12 min-w-0 rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" /></label>
              <label className="grid gap-2 text-sm font-medium text-ink"><span>Through</span><input aria-label="Report end date" type="date" value={customEnd} max={today} min={customStart || undefined} onChange={(event) => setCustomEnd(event.target.value)} className="min-h-12 min-w-0 rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" /></label>
            </div>
          ) : (
            <div className="rounded-tile bg-cream/70 px-4 py-3 text-sm text-muted">
              <CalendarDays aria-hidden="true" className="mr-2 inline size-4" />
              Through {formatDateKey(today, { month: 'short', day: 'numeric', year: 'numeric' }, timezone)}
            </div>
          )}
          <p className="text-xs text-muted md:text-right">Times shown in {timezone}</p>
        </div>
        {customDateError ? <p role="alert" className="mt-3 text-sm text-ink">{customDateError}</p> : null}
      </Card>

      {settingsError ? <p role="alert" className="rounded-tile border border-line bg-accent-soft/60 p-4 text-sm text-ink">Your profile preferences could not be loaded. Retry the page before generating a report.</p> : null}
      {settingsLoading ? <p role="status" className="rounded-tile bg-surface p-4 text-sm text-muted shadow-soft">Loading report preferences…</p> : null}

      {period.valid && !customDateError ? (
        <>
          {/* 1 & 2. Personal Profile + Health Assessment & Daily Goals */}
          <Card className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <h2 className="text-xl font-semibold text-ink">{userName}</h2>
                <p className="mt-1 text-sm text-muted">
                  {formatDateKey(period.startDate, { month: 'short', day: 'numeric', year: 'numeric' }, timezone)} – {formatDateKey(period.endDate, { month: 'short', day: 'numeric', year: 'numeric' }, timezone)}
                </p>
              </div>
              <p className="text-xs text-muted">Generated {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(generatedAt)}</p>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Personal &amp; health profile</h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Age</p><p className="mt-1 font-semibold text-ink">{formatNumber(assessment?.profile.age, ' yrs')}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Height</p><p className="mt-1 font-semibold text-ink">{formatNumber(latestBody.heightCm, ' cm')}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Latest weight</p><p className="mt-1 font-semibold text-ink">{formatNumber(latestBody.weightKg, ' kg')}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Latest BMI</p><p className="mt-1 font-semibold text-ink">{formatNumber(latestBody.bmi)}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Gender</p><p className="mt-1 font-semibold capitalize text-ink">{assessment?.profile.gender ? assessment.profile.gender.toLowerCase() : 'Not recorded'}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Dietary preference</p><p className="mt-1 font-semibold capitalize text-ink">{foodStyleLabel}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Health goal</p><p className="mt-1 font-semibold text-ink">{goalLabel}</p></div>
                <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">BMR / Maintenance (TDEE)</p><p className="mt-1 font-semibold text-ink">{assessment?.estimate.restingEnergyKcal != null ? `${assessment.estimate.restingEnergyKcal.toLocaleString()} / ${assessment.estimate.maintenanceCaloriesKcal?.toLocaleString() ?? '—'} kcal` : 'Not available'}</p></div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Personalized daily goals &amp; period totals</h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile bg-cream/70 p-4"><p className="text-xs text-muted">Daily calorie goal</p><p className="mt-1 text-lg font-semibold text-ink">{formatNumber(effectiveTargets.calories, ' kcal/day')}</p></div>
                <div className="rounded-tile bg-cream/70 p-4"><p className="text-xs text-muted">Daily macro goals</p><p className="mt-1 text-sm font-semibold text-ink">{effectiveTargets.proteinG != null ? `P ${effectiveTargets.proteinG}g · C ${effectiveTargets.carbsG ?? '—'}g · F ${effectiveTargets.fatG ?? '—'}g` : 'Complete assessment'}</p></div>
                <div className="rounded-tile bg-cream/70 p-4"><p className="text-xs text-muted">Meals logged</p><p className="mt-1 text-lg font-semibold text-ink">{reportStatus(smartAnalytics.isLoading, smartAnalytics.error, smartAnalytics.data?.summary.mealCount)}</p></div>
                <div className="rounded-tile bg-cream/70 p-4"><p className="text-xs text-muted">Total calories (period)</p><p className="mt-1 text-lg font-semibold text-ink">{smartAnalytics.isLoading ? 'Loading…' : formatNumber(smartAnalytics.data?.summary.caloriesKcal.total, ' kcal', '0 kcal')}</p></div>
              </div>
              {assessment && !assessment.completion.complete ? (
                <p className="wellora-print-hide mt-3 text-xs text-muted">
                  Your wellness assessment is incomplete. <Link className="font-semibold text-ink underline" to="/onboarding">Complete your health assessment</Link> to calculate personalized daily targets.
                </p>
              ) : null}
            </div>
          </Card>

          {/* 3. Daily Nutrition Summary */}
          <Card className="space-y-4">
            <ReportSection title="Daily nutrition summary" error={smartAnalytics.error} isLoading={smartAnalytics.isLoading} count={dailyRows.length}>
              {dailyRows.length > 0 ? (
                <div className="overflow-x-auto rounded-tile border border-line">
                  <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                    <thead className="bg-cream text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Date</th>
                        <th className="px-4 py-3 font-semibold">Meals</th>
                        <th className="px-4 py-3 font-semibold">Calories</th>
                        <th className="px-4 py-3 font-semibold">Protein</th>
                        <th className="px-4 py-3 font-semibold">Carbs</th>
                        <th className="px-4 py-3 font-semibold">Fat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {dailyRows.map((day) => (
                        <tr key={day.date}>
                          <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                            {formatDateKey(day.date, { month: 'short', day: 'numeric', year: 'numeric' }, timezone)}
                          </th>
                          <td className="px-4 py-3 text-muted">{day.mealCount}</td>
                          <td className="px-4 py-3 text-ink">{day.caloriesKcal.total == null ? 'Not recorded' : formatNumber(day.caloriesKcal.total, ' kcal')}</td>
                          <td className="px-4 py-3 text-ink">{day.proteinG.total == null ? 'Not recorded' : formatNumber(day.proteinG.total, ' g')}</td>
                          <td className="px-4 py-3 text-ink">{day.carbohydratesG.total == null ? 'Not recorded' : formatNumber(day.carbohydratesG.total, ' g')}</td>
                          <td className="px-4 py-3 text-ink">{day.fatG.total == null ? 'Not recorded' : formatNumber(day.fatG.total, ' g')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No meals recorded in this date range.</p>
              )}
            </ReportSection>
          </Card>

          {/* 4. Period Nutrient Breakdown (including Vitamins & Minerals) */}
          <Card className="space-y-4">
            <ReportSection title="Nutrient breakdown (period totals)" error={smartMeals.error} isLoading={smartMeals.isLoading} count={mealRows.length}>
              {provenance ? (
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-accent-soft px-3 py-1 font-medium text-ink">Verified items: {provenance.verifiedCount}</span>
                  <span className="rounded-full bg-cream px-3 py-1 font-medium text-ink">Estimated items: {provenance.estimatedCount}</span>
                  <span className="rounded-full bg-screen px-3 py-1 font-medium text-muted">Unavailable items: {provenance.unknownCount}</span>
                </div>
              ) : null}
              {mealRows.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {periodNutrients.map((nutrient) => (
                    <div key={nutrient.key} className="rounded-tile bg-screen p-3">
                      <p className="text-[11px] font-medium text-muted">{nutrient.label}</p>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                        {nutrient.total === null ? 'Not recorded' : `${nutrient.total.toLocaleString()} ${nutrient.unit}`}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">
                        {nutrient.recordedItems}/{nutrient.totalItems} items
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No meal nutrition recorded in this date range.</p>
              )}
            </ReportSection>
          </Card>

          {/* 5. Meal History */}
          <Card className="space-y-4">
            <ReportSection title="Meal history" error={smartMeals.error} isLoading={smartMeals.isLoading} count={mealRows.length} incomplete={smartMeals.data?.complete === false}>
              {mealRows.length > 0 ? (
                <div className="overflow-x-auto rounded-tile border border-line">
                  <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                    <thead className="bg-cream text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Meal &amp; items</th>
                        <th className="px-4 py-3 font-semibold">Type</th>
                        <th className="px-4 py-3 font-semibold">Recorded</th>
                        <th className="px-4 py-3 font-semibold">Calories</th>
                        <th className="px-4 py-3 font-semibold">Nutrition source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {mealRows.map((meal) => {
                        const { totals } = summarizeSmartNutrition(meal.items.map((item) => item.nutrition))
                        const sources = Array.from(new Set(meal.items.map((item) =>
                          item.nutritionStatus === 'LLM_ESTIMATED'
                            ? 'Estimated'
                            : item.nutritionStatus === 'VERIFIED_SOURCE'
                              ? 'Verified'
                              : item.nutritionStatus === 'USER_ENTERED'
                                ? 'User-entered'
                                : 'Not recorded',
                        )))
                        return (
                          <tr key={meal.publicId}>
                            <th scope="row" className="px-4 py-3 font-medium text-ink">
                              {meal.items.map((item) => `${item.foodName} (${item.quantity} ${item.servingUnit})`).join(', ')}
                            </th>
                            <td className="whitespace-nowrap px-4 py-3 capitalize text-muted">{meal.mealType.toLowerCase()}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-muted">{formatInstant(meal.loggedAt, timezone)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-ink">
                              {totals.caloriesKcal == null ? 'Not recorded' : formatNumber(totals.caloriesKcal, ' kcal')}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-muted">{sources.join(', ')}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No meals recorded in this date range.</p>
              )}
            </ReportSection>
          </Card>

          {/* 6, 7 & 8. Exercise, Weight & BMI History, Water Intake */}
          <Card className="grid gap-6 lg:grid-cols-3">
            <ReportSection title="Exercise history" error={exercise.error} isLoading={exercise.isLoading} count={exercise.data?.rows.length} incomplete={exercise.data?.complete === false}>
              {exercise.data?.rows.length ? (
                <>
                  <p className="text-xs text-muted">Total duration: <strong className="text-ink">{totalExerciseMinutes.toLocaleString()} min</strong></p>
                  <ul className="divide-y divide-line rounded-tile border border-line">
                    {exercise.data.rows.map((entry) => (
                      <li key={entry.exerciseId} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                        <span className="font-medium text-ink">{entry.activityType}</span>
                        <span className="text-muted">{entry.durationMin} min · {formatNumber(entry.caloriesBurned, ' kcal')} · {formatInstant(entry.loggedAt, timezone)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No exercise records in this range.</p>
              )}
            </ReportSection>

            <ReportSection title="Weight & BMI history" error={metrics.error} isLoading={metrics.isLoading} count={metrics.data?.rows.length} incomplete={metrics.data?.complete === false}>
              {metrics.data?.rows.length ? (
                <ul className="divide-y divide-line rounded-tile border border-line">
                  {metrics.data.rows.map((entry: PostgresBodyMetric) => {
                    const rowBmi = entry.heightCm && entry.heightCm > 0
                      ? Number((entry.weightKg / ((entry.heightCm / 100) ** 2)).toFixed(1))
                      : null
                    return (
                      <li key={entry.metricId} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                        <span className="font-medium text-ink">
                          {formatNumber(entry.weightKg, ' kg')}{rowBmi != null ? ` · BMI ${rowBmi}` : ''}
                        </span>
                        <span className="text-muted">{formatInstant(entry.recordedAt, timezone)}</span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No body measurements in this range.</p>
              )}
            </ReportSection>

            <ReportSection title="Water intake summary" error={water.error} isLoading={water.isLoading} count={water.data?.waterLogs.length}>
              {water.data?.waterLogs.length ? (
                <>
                  <p className="text-xs text-muted">Total intake: <strong className="text-ink">{totalWaterMl.toLocaleString()} ml</strong></p>
                  <ul className="divide-y divide-line rounded-tile border border-line">
                    {water.data.waterLogs.slice(0, 20).map((entry: PostgresWaterIntake) => (
                      <li key={entry.publicId} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                        <span className="font-medium text-ink">{entry.amountMl.toLocaleString()} ml</span>
                        <span className="text-muted">{formatInstant(entry.loggedAt, timezone)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="rounded-tile bg-cream/70 p-4 text-sm text-muted">No water entries in this range.</p>
              )}
            </ReportSection>
          </Card>
        </>
      ) : null}

      <div className="wellora-print-hide flex items-center gap-2 text-xs text-muted">
        <FileDown aria-hidden="true" className="size-4" />
        Use your browser’s print dialog and choose “Save as PDF” to download a copy.
      </div>
    </main>
  )
}
