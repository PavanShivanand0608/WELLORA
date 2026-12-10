import { useState } from 'react'
import {
  ArrowUpRight,
  Clock3,
  Droplets,
  Flame,
  Sprout,
  TrendingUp,
  Utensils,
  Wheat,
  type LucideIcon,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { FoodArt } from '../components/FoodArt'
import { PersonalizedNutrientBoard } from '../components/dashboard/PersonalizedNutrientBoard'
import { Badge, Button, Card } from '../components/ui'
import { useSettings } from '../context/SettingsContext'
import { formatDateKey, getDateKeyInTimezone, getDateTimeBoundsInTimezone, getTimeKeyInTimezone, shiftDateKey } from '../lib/date'
import { useDashboardAnalytics, useNutritionTrends } from '../hooks/useAnalytics'
import { useHealthAssessment } from '../hooks/useHealthAssessment'
import { useSmartMealAnalytics, useSmartMealsForDate } from '../hooks/useSmartMeals'
import { computeRemainingStatus, mergeDailyNutritionSeries, resolveEffectiveTargets } from '../lib/dashboardNutrition'
import { summarizeSmartNutrition, formatSmartNutrient } from '../lib/smartNutrition'
import type { SmartMealMetric } from '../api/smartMeals'
import type { MealEntry } from '../types/meal'

interface ProgressBarProps {
  label: string
  value: number | null
  max?: number
  fillClass?: string
}

function ProgressBar({ label, value, max, fillClass = 'bg-accent' }: ProgressBarProps) {
  const progress = value !== null && max !== undefined && max > 0 ? Math.min((value / max) * 100, 100) : 0

  return (
    <div
      {...(max !== undefined && max > 0 ? {
        role: 'progressbar',
        'aria-label': label,
        'aria-valuemin': 0,
        'aria-valuemax': max,
        'aria-valuenow': value === null ? 0 : Math.min(value, max),
        'aria-valuetext': value === null ? 'No nutrition values recorded' : `${value} of ${max}`,
      } : { 'aria-hidden': true })}
      className="h-2.5 overflow-hidden rounded-full bg-line"
    >
      <div
        className={`h-full rounded-full ${fillClass}`}
        style={{ width: `${progress}%` }}
      />
    </div>
  )
}

interface MacroCardProps {
  label: string
  value: number | null
  goal?: number
  icon: LucideIcon
  fillClass: string
  iconClass: string
}

function MacroCard({
  fillClass,
  goal,
  icon: Icon,
  iconClass,
  label,
  value,
}: MacroCardProps) {
  const percentage = value === null || goal === undefined ? null : Math.min(Math.round((value / goal) * 100), 100)

  return (
    <Card className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-tile ${iconClass}`}>
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <h3 className="truncate text-sm font-semibold text-ink">{label}</h3>
        </div>
        <span className="text-xs font-semibold text-muted">{percentage === null ? '—' : `${percentage}%`}</span>
      </div>
      <p className="mt-5 text-2xl font-semibold tracking-tight text-ink">
        {value === null ? '—' : value}
        <span className="ml-1 text-sm font-medium text-muted">g</span>
      </p>
      <p className="mt-1 text-xs text-muted">{goal === undefined ? 'No configured goal preference' : value === null ? `of your ${goal} g preference` : `of your ${goal} g preference`}</p>
      <div className="mt-4">
        <ProgressBar label={`${label} toward your configured preference`} value={value} max={goal} fillClass={fillClass} />
      </div>
    </Card>
  )
}

function formatMealTime(loggedAt: string) {
  return new Intl.DateTimeFormat('en', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(loggedAt))
}

function MealSummaryRow({ meal }: { meal: MealEntry }) {
  const mealLabel = meal.mealType.charAt(0) + meal.mealType.slice(1).toLowerCase()
  const isUnplanned = meal.logType === 'UNPLANNED'

  return (
    <article className="flex min-w-0 items-center gap-3 rounded-tile border border-line bg-screen p-3 sm:gap-4 sm:p-4">
      <div className="grid size-14 shrink-0 place-items-center rounded-tile bg-cream p-1.5 sm:size-16">
        <FoodArt variant={meal.foodArt} className="size-full" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            {mealLabel}
          </span>
          <Badge variant={isUnplanned ? 'unplanned' : 'regular'}>
            {isUnplanned ? 'Unplanned' : 'Regular'}
          </Badge>
        </div>
        <h3 className="mt-1 truncate text-sm font-semibold text-ink">
          {meal.foodName}
        </h3>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          <Clock3 aria-hidden="true" className="size-3.5" />
          {formatMealTime(meal.loggedAt)}
          {meal.eatingCueDetail || meal.eatingCue ? (
            <span>· {(meal.eatingCueDetail ?? meal.eatingCue)?.toLowerCase().replaceAll('_', ' ')}</span>
          ) : null}
        </p>
      </div>
      <p className="shrink-0 text-right">
        <span className="block text-sm font-semibold tabular-nums text-ink">
          {meal.calories?.toLocaleString() ?? '—'}
        </span>
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
          kcal
        </span>
      </p>
    </article>
  )
}

function greetingForHour(hour: number) {
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function Dashboard() {
  const navigate = useNavigate()
  const { settings, isLoading: settingsLoading } = useSettings()
  const healthAssessmentQuery = useHealthAssessment()
  const timezone = settings.applicationPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const [mountedAt] = useState(() => new Date())
  const [selectedDateOverride, setSelectedDateOverride] = useState<string | null>(null)
  const [trendDays, setTrendDays] = useState<7 | 30 | 90 | 180 | 'CUSTOM'>(7)
  const [customTrendStart, setCustomTrendStart] = useState(() => shiftDateKey(getDateKeyInTimezone(mountedAt, timezone), -29))
  const [customTrendEnd, setCustomTrendEnd] = useState(() => getDateKeyInTimezone(mountedAt, timezone))
  const selectedDate = selectedDateOverride ?? getDateKeyInTimezone(mountedAt, timezone)
  const dashboardQuery = useDashboardAnalytics(selectedDate, timezone, !settingsLoading)
  const selectedDateBounds = getDateTimeBoundsInTimezone(selectedDate, timezone)
  const presetTrendDays = trendDays === 'CUSTOM' ? null : trendDays
  const trendStartDate = trendDays === 'CUSTOM' ? customTrendStart : shiftDateKey(selectedDate, 1 - trendDays)
  const trendEndDate = trendDays === 'CUSTOM' ? customTrendEnd : selectedDate
  const trendSpanDays = (Date.parse(`${trendEndDate}T00:00:00.000Z`) - Date.parse(`${trendStartDate}T00:00:00.000Z`)) / 86_400_000 + 1
  const customTrendValid = trendDays !== 'CUSTOM' || Boolean(customTrendStart && customTrendEnd && customTrendStart <= customTrendEnd && trendSpanDays <= 366)
  const trendsQuery = useNutritionTrends({ startDate: trendStartDate, endDate: trendEndDate, timezone }, !settingsLoading && customTrendValid)
  const smartWeekStart = shiftDateKey(selectedDate, -6)
  const smartWeekBounds = { ...getDateTimeBoundsInTimezone(smartWeekStart, timezone), endDate: selectedDateBounds.endDate }
  const trendStartBounds = getDateTimeBoundsInTimezone(trendStartDate, timezone)
  const trendEndBounds = getDateTimeBoundsInTimezone(trendEndDate, timezone)
  const smartDayAnalyticsQuery = useSmartMealAnalytics(selectedDateBounds.startDate, selectedDateBounds.endDate, timezone, !settingsLoading)
  const smartDayMealsQuery = useSmartMealsForDate(selectedDate, timezone, !settingsLoading)
  const smartMealsQuery = useSmartMealAnalytics(smartWeekBounds.startDate, smartWeekBounds.endDate, timezone, !settingsLoading)
  const smartTrendQuery = useSmartMealAnalytics(
    trendStartBounds.startDate,
    trendEndBounds.endDate,
    timezone,
    !settingsLoading && customTrendValid && trendDays !== 7,
  )
  const formatSmartMetric = (metric: SmartMealMetric | undefined, unit: string) => {
    if (!metric || metric.total === null) return '—'
    const rounded = Math.round(metric.total).toLocaleString()
    return metric.complete ? `${rounded} ${unit}` : `~${rounded} ${unit}`
  }
  const todayMeals = dashboardQuery.data?.meals ?? []
  const totals = dashboardQuery.data?.summary
  const goals = totals?.goals ?? {}
  const effectiveTargets = resolveEffectiveTargets(goals, healthAssessmentQuery.data?.estimate)
  const smartDaySummary = smartDayAnalyticsQuery.data?.summary
  const hasSmartDay = Boolean(smartDaySummary && smartDaySummary.mealCount > 0)
  const dayMealCount = hasSmartDay ? (smartDaySummary?.mealCount ?? 0) : (totals?.mealCount ?? 0)
  const consumed = hasSmartDay
    ? (smartDaySummary?.caloriesKcal.total !== null && smartDaySummary?.caloriesKcal.total !== undefined
        ? Math.round(smartDaySummary.caloriesKcal.total)
        : null)
    : dayMealCount === 0 && !dashboardQuery.isLoading && !smartDayAnalyticsQuery.isLoading
      ? 0
      : (totals?.calories.total ?? null)
  const goal = effectiveTargets.calories ?? undefined
  const calorieRemaining = computeRemainingStatus(consumed, goal ?? null)
  const activeSmartTrendDaily = trendDays === 7 ? smartMealsQuery.data?.daily : smartTrendQuery.data?.daily
  const trendDateKeys = (trendsQuery.data?.days ?? []).map((day) => day.date)
  const mergedTrendDays = mergeDailyNutritionSeries(trendDateKeys, activeSmartTrendDaily, trendsQuery.data?.days)
  const trendData = mergedTrendDays.map((day) => ({
    ...day,
    label: formatDateKey(day.date, { month: 'short', day: 'numeric' }, timezone),
  }))
  const last7DateKeys = Array.from({ length: 7 }, (_, index) => shiftDateKey(smartWeekStart, index))
  const last7Days = mergeDailyNutritionSeries(
    last7DateKeys,
    smartMealsQuery.data?.daily,
    trendDays === 7 ? trendsQuery.data?.days : undefined,
  )
  const calorieDays = trendData.filter((day) => day.caloriesTotal !== null)
  const averageCalories = calorieDays.length > 0 ? Math.round(calorieDays.reduce((sum, day) => sum + (day.caloriesTotal ?? 0), 0) / calorieDays.length) : null
  const today = formatDateKey(selectedDate, undefined, timezone)
  const greeting = greetingForHour(Number(getTimeKeyInTimezone(mountedAt, timezone).slice(0, 2)))
  const goalLabel = healthAssessmentQuery.data?.assessment.goalType === 'LOSE'
    ? 'Weight loss'
    : healthAssessmentQuery.data?.assessment.goalType === 'GAIN'
      ? 'Weight gain'
      : healthAssessmentQuery.data?.assessment.goalType === 'MAINTAIN'
        ? 'Maintenance'
        : null

  return (
    <main className="min-w-0 space-y-6 sm:space-y-8">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            {today}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-ink sm:text-4xl">
            {greeting}, {settings.profile.fullName}.
          </h1>
        </div>
        <label className="flex min-h-11 self-start items-center gap-2 rounded-tile border border-line bg-surface px-3 text-xs font-medium text-muted focus-within:ring-2 focus-within:ring-accent sm:self-auto">
          <span className="whitespace-nowrap">Date</span>
          <input aria-label="Dashboard date" type="date" value={selectedDate} onChange={(event) => { if (event.target.value) setSelectedDateOverride(event.target.value) }} className="min-w-0 bg-transparent text-ink outline-none" />
        </label>
      </section>

      {dashboardQuery.error || trendsQuery.error || smartMealsQuery.error || smartDayAnalyticsQuery.error || smartDayMealsQuery.error ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-4 text-sm text-ink">{dashboardQuery.error instanceof Error ? dashboardQuery.error.message : trendsQuery.error instanceof Error ? trendsQuery.error.message : smartMealsQuery.error instanceof Error ? smartMealsQuery.error.message : smartDayAnalyticsQuery.error instanceof Error ? smartDayAnalyticsQuery.error.message : smartDayMealsQuery.error instanceof Error ? smartDayMealsQuery.error.message : 'Your dashboard summary could not be loaded.'}</p> : null}

      {healthAssessmentQuery.data ? <Card className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Your health snapshot</p>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink">
            <span>Weight: <strong>{healthAssessmentQuery.data.profile.weightKg == null ? 'Not set' : `${healthAssessmentQuery.data.profile.weightKg} kg`}</strong></span>
            <span>BMI: <strong>{healthAssessmentQuery.data.estimate.bmi == null ? '—' : healthAssessmentQuery.data.estimate.bmi}</strong></span>
            <span>Estimated daily maintenance: <strong>{healthAssessmentQuery.data.estimate.maintenanceCaloriesKcal == null ? '—' : `${healthAssessmentQuery.data.estimate.maintenanceCaloriesKcal.toLocaleString()} kcal`}</strong></span>
            <span>Daily calorie goal: <strong>{goal !== undefined ? `${goal.toLocaleString()} kcal${goalLabel ? ` (${goalLabel})` : ''}` : 'Not available yet'}</strong></span>
          </div>
          {effectiveTargets.source === 'UNAVAILABLE' ? (
            <p className="mt-2 text-xs text-muted">{healthAssessmentQuery.data.estimate.explanation}</p>
          ) : null}
        </div>
        <Button variant="light" className="min-h-10 px-3 text-xs" onClick={() => navigate('/onboarding')}>
          {healthAssessmentQuery.data.completion.complete ? 'Update assessment' : 'Complete assessment'}
        </Button>
      </Card> : null}

      <section aria-labelledby="daily-summary-title">
        <Card className="overflow-hidden">
          <div className="grid gap-6 md:grid-cols-[1.1fr_0.9fr] md:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-ink">
                  <Flame aria-hidden="true" className="size-4" />
                </span>
                <h2 id="daily-summary-title">Daily calorie summary</h2>
              </div>
              <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-5xl font-semibold tracking-[-0.055em] text-ink sm:text-6xl">
                  {consumed === null ? '—' : consumed.toLocaleString()}
                </p>
                <p className="text-sm font-medium text-muted">calories consumed</p>
              </div>
              <p className="mt-2 text-sm text-muted">
                {goal === undefined
                  ? 'Complete your wellness assessment to set a daily calorie goal.'
                  : `Daily goal: ${goal.toLocaleString()} kcal`}
              </p>
            </div>

            <div className="rounded-tile bg-screen p-4 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                    {calorieRemaining.isOver ? 'Over daily goal' : 'Remaining calories'}
                  </p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-ink">
                    {calorieRemaining.isOver
                      ? `${calorieRemaining.exceededBy?.toLocaleString() ?? '0'} kcal`
                      : calorieRemaining.remaining === null
                        ? '—'
                        : `${calorieRemaining.remaining.toLocaleString()} kcal`}
                  </p>
                  {calorieRemaining.isOver && goal !== undefined ? (
                    <p className="mt-1 text-xs text-muted">0 kcal left · Exceeded your {goal.toLocaleString()} kcal target</p>
                  ) : null}
                </div>
                <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-ink">
                  {calorieRemaining.percentage === null ? '—' : `${calorieRemaining.percentage}%`}
                </span>
              </div>
              <div className="mt-5">
                <ProgressBar
                  label="Calories consumed toward your daily goal"
                  value={consumed}
                  max={goal}
                />
              </div>
            </div>
          </div>
        </Card>
      </section>

      <section aria-labelledby="smart-postgres-summary-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="smart-postgres-summary-title" className="text-lg font-semibold text-ink">Today&apos;s nutrition breakdown</h2>
            <p className="mt-1 text-xs text-muted">
              {smartDayAnalyticsQuery.data ? `${smartDayAnalyticsQuery.data.summary.mealCount} meal${smartDayAnalyticsQuery.data.summary.mealCount === 1 ? '' : 's'} · ${smartDayAnalyticsQuery.data.summary.itemCount} item${smartDayAnalyticsQuery.data.summary.itemCount === 1 ? '' : 's'}` : 'Daily calories, protein, carbs, and fat.'}
            </p>
          </div>
          <Button variant="dark" className="h-10" icon={Utensils} onClick={() => navigate('/meals')}>Log a meal</Button>
        </div>

        {(smartMealsQuery.isLoading || smartDayAnalyticsQuery.isLoading) ? <Card role="status" className="p-4 text-sm text-muted">Loading nutrition summary…</Card> : null}
        {(smartMealsQuery.error || smartDayAnalyticsQuery.error) ? <Card role="alert" className="p-4 text-sm text-ink">Meal analytics could not be loaded right now.</Card> : null}

        {!smartDayAnalyticsQuery.isLoading && !smartDayAnalyticsQuery.error && smartDayAnalyticsQuery.data ? <Card className="space-y-4 p-4 sm:p-5">
          {smartDayAnalyticsQuery.data.summary.provenance ? <div className="flex flex-wrap gap-1.5 text-[11px] text-muted">
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-ink">Verified nutrition: {smartDayAnalyticsQuery.data.summary.provenance.verifiedCount}</span>
            <span className="rounded-full bg-cream px-2.5 py-0.5 text-ink">Estimated nutrition: {smartDayAnalyticsQuery.data.summary.provenance.estimatedCount}</span>
          </div> : null}
          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
            {([
              ['Calories', 'caloriesKcal', 'kcal', effectiveTargets.calories, totals?.calories.total ?? null],
              ['Protein', 'proteinG', 'g', effectiveTargets.proteinG, totals?.proteinG.total ?? null],
              ['Carbohydrates', 'carbohydratesG', 'g', effectiveTargets.carbsG, totals?.carbsG.total ?? null],
              ['Fat', 'fatG', 'g', effectiveTargets.fatG, totals?.fatG.total ?? null],
            ] as const).map(([label, key, unit, targetValue, legacyTotal]) => {
              const metric = smartDayAnalyticsQuery.data!.summary[key]
              const consumedValue = hasSmartDay
                ? metric.total
                : dayMealCount === 0
                  ? 0
                  : legacyTotal
              const status = computeRemainingStatus(consumedValue, targetValue)
              const displayConsumed = consumedValue === null
                ? '—'
                : `${hasSmartDay && !metric.complete ? '~' : ''}${Math.round(consumedValue).toLocaleString()} ${unit}`
              return <div key={key} className="space-y-2 rounded-tile bg-screen p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted">
                  <span className="font-medium text-ink">{label}</span>
                  <span className="font-semibold text-ink">{status.percentage === null ? '—' : `${status.percentage}%`}</span>
                </div>
                <p className="text-lg font-semibold tabular-nums text-ink">{displayConsumed}</p>
                <div className="space-y-0.5 text-[11px] text-muted">
                  <p>{targetValue != null ? `Target: ${targetValue.toLocaleString()} ${unit}` : 'Complete assessment for target'}</p>
                  <p>
                    {status.isOver
                      ? `Over by ${status.exceededBy?.toLocaleString()} ${unit}`
                      : status.remaining !== null
                        ? `${status.remaining.toLocaleString()} ${unit} remaining`
                        : targetValue != null
                          ? 'Consumed nutrition unavailable'
                          : 'Target unavailable'}
                  </p>
                </div>
                <ProgressBar label={`${label} toward daily goal`} value={consumedValue} max={targetValue ?? undefined} fillClass={key === 'caloriesKcal' ? 'bg-accent' : 'bg-panel'} />
              </div>
            })}
          </div>
        </Card> : null}

        {!smartMealsQuery.isLoading && !smartMealsQuery.error && smartMealsQuery.data ? <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Last 7 days</h3>
            <span className="text-xs text-muted">{smartWeekStart} to {selectedDate}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Meals</p><p className="mt-1 font-semibold text-ink">{smartMealsQuery.data.summary.mealCount}</p></div>
            {([['Calories', 'caloriesKcal', 'kcal'], ['Protein', 'proteinG', 'g'], ['Carbohydrates', 'carbohydratesG', 'g'], ['Fat', 'fatG', 'g']] as const).map(([label, key, unit]) => (
              <div key={key} className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 font-semibold tabular-nums text-ink">{formatSmartMetric(smartMealsQuery.data!.summary[key], unit)}</p></div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h4 className="text-sm font-semibold text-ink">Daily breakdown</h4>
              <ul className="mt-2 space-y-2 text-xs">
                {last7Days.map((day) => (
                  <li key={day.date} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-screen/50 p-2.5">
                    <div>
                      <span className="font-semibold text-ink">{formatDateKey(day.date, { weekday: 'short', month: 'short', day: 'numeric' }, timezone)}</span>
                      <span className="ml-2 text-muted">{day.mealCount} meal{day.mealCount === 1 ? '' : 's'}</span>
                    </div>
                    <span className="tabular-nums text-ink">
                      {day.mealCount === 0
                        ? 'No meals logged'
                        : `${day.caloriesTotal == null ? '—' : `${day.caloriesTotal.toLocaleString()} kcal`} · P ${day.proteinGTotal == null ? '—' : `${day.proteinGTotal} g`} · C ${day.carbsGTotal == null ? '—' : `${day.carbsGTotal} g`} · F ${day.fatGTotal == null ? '—' : `${day.fatGTotal} g`}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-semibold text-ink">By meal type</h4>
              {smartMealsQuery.data.mealTypeBreakdown.length ? <ul className="mt-2 space-y-2 text-xs">
                {smartMealsQuery.data.mealTypeBreakdown.map((row) => (
                  <li key={row.mealType} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-screen/50 p-2.5">
                    <div>
                      <span className="font-semibold text-ink">{row.mealType[0] + row.mealType.slice(1).toLowerCase()}</span>
                      <span className="ml-2 text-muted">{row.mealCount} meal{row.mealCount === 1 ? '' : 's'}</span>
                    </div>
                    <span className="tabular-nums text-ink">
                      {formatSmartMetric(row.caloriesKcal, 'kcal')} · P {formatSmartMetric(row.proteinG, 'g')} · C {formatSmartMetric(row.carbohydratesG, 'g')} · F {formatSmartMetric(row.fatG, 'g')}
                    </span>
                  </li>
                ))}
              </ul> : <p className="mt-2 text-xs text-muted">Meal-type breakdown will appear after you log a meal.</p>}
            </div>
          </div>
        </Card> : null}

        <Card className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Today&apos;s meals · {today}</h3>
            <Button variant="light" className="min-h-9 px-3 text-xs" icon={ArrowUpRight} iconPosition="trailing" onClick={() => navigate('/meals')}>View meal history</Button>
          </div>
          {smartDayMealsQuery.isLoading ? <p role="status" className="text-xs text-muted">Loading today&apos;s meals…</p> : null}
          {!smartDayMealsQuery.isLoading && !smartDayMealsQuery.error && (smartDayMealsQuery.data?.meals.length ?? 0) === 0 ? <p className="rounded-tile border border-dashed border-line bg-screen p-3 text-xs text-muted">No meals recorded for {today}.</p> : null}
          {(smartDayMealsQuery.data?.meals.length ?? 0) > 0 ? <div className="grid gap-3 lg:grid-cols-2">
            {smartDayMealsQuery.data!.meals.map((group) => {
              const { totals: groupTotals } = summarizeSmartNutrition(group.items.map((item) => item.nutrition))
              return <article key={group.publicId} className="space-y-2 rounded-tile border border-line bg-screen p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-ink">{group.mealType[0] + group.mealType.slice(1).toLowerCase()}</span>
                    <Badge variant={group.logType === 'UNPLANNED' ? 'unplanned' : 'regular'}>{group.logType === 'UNPLANNED' ? 'Unplanned' : 'Meal'}</Badge>
                    <span className="text-[11px] text-muted">{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(new Date(group.loggedAt))}</span>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-ink">{groupTotals.caloriesKcal == null ? '—' : `${formatSmartNutrient(groupTotals.caloriesKcal)} kcal`}</span>
                </div>
                <p className="text-xs text-muted">{group.items.map((item) => `${item.foodName} (${item.quantity} ${item.servingUnit})`).join(' · ')}</p>
                <p className="text-[11px] tabular-nums text-muted">P {formatSmartNutrient(groupTotals.proteinG)} g · C {formatSmartNutrient(groupTotals.carbohydratesG)} g · F {formatSmartNutrient(groupTotals.totalFatG)} g</p>
              </article>
            })}
          </div> : null}
        </Card>
      </section>

      {!hasSmartDay && (totals?.mealCount ?? 0) > 0 ? (
        <section aria-label="Macronutrient summary" className="grid gap-4 md:grid-cols-3">
          <MacroCard
            fillClass="bg-accent"
            goal={goals.proteinG}
            icon={Sprout}
            iconClass="bg-accent-soft text-ink"
            label="Protein"
            value={totals?.proteinG.total ?? null}
          />
          <MacroCard
            fillClass="bg-backdrop"
            goal={goals.carbsG}
            icon={Wheat}
            iconClass="bg-cream text-panel"
            label="Carbohydrates"
            value={totals?.carbsG.total ?? null}
          />
          <MacroCard
            fillClass="bg-panel"
            goal={goals.fatG}
            icon={Droplets}
            iconClass="bg-sand text-ink"
            label="Fat"
            value={totals?.fatG.total ?? null}
          />
        </section>
      ) : null}

      <PersonalizedNutrientBoard selectedDate={selectedDate} />

      <section className="grid min-w-0 gap-6">
        <Card className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp aria-hidden="true" className="size-4 text-panel" />
                <h2 className="text-base font-semibold text-ink">Calorie trend</h2>
              </div>
              <p className="mt-1 text-xs text-muted">{calorieDays.length ? `${averageCalories?.toLocaleString()} kcal average across ${calorieDays.length} days` : 'No recorded calories in this date range'}</p>
            </div>
            <label className="grid gap-1 text-[11px] font-medium text-muted">History range
              <select aria-label="Nutrition history range" className="min-h-10 rounded-tile border border-line bg-surface px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={trendDays} onChange={(event) => setTrendDays(event.target.value === 'CUSTOM' ? 'CUSTOM' : Number(event.target.value) as 7 | 30 | 90 | 180)}>
                <option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>6 months</option><option value="CUSTOM">Custom dates</option>
              </select>
            </label>
            {trendDays === 'CUSTOM' ? <div className="flex flex-wrap gap-2">
              <label className="grid gap-1 text-[11px] font-medium text-muted">From<input aria-label="Nutrition trend start date" className="min-h-10 rounded-tile border border-line bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" type="date" value={customTrendStart} onChange={(event) => setCustomTrendStart(event.target.value)} /></label>
              <label className="grid gap-1 text-[11px] font-medium text-muted">Through<input aria-label="Nutrition trend end date" className="min-h-10 rounded-tile border border-line bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" type="date" value={customTrendEnd} onChange={(event) => setCustomTrendEnd(event.target.value)} /></label>
            </div> : null}
            <div className="flex items-center gap-4 text-[11px] font-medium text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-accent" /> Calories
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-px w-4 border-t border-dashed border-muted" /> Goal
              </span>
            </div>
          </div>
          <div
            role="img"
                aria-label={`Area chart of recorded daily calories across ${presetTrendDays ?? `${trendSpanDays} custom`} days`}
            className="mt-5 h-[230px] min-w-0 w-full"
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trendData}
                margin={{ top: 6, right: 8, bottom: 0, left: -18 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--color-line)"
                  strokeDasharray="3 5"
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                  tickMargin={10}
                  interval={presetTrendDays === 7 ? 0 : 'preserveStartEnd'}
                />
                <YAxis
                  domain={[0, 'auto']}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
                  tickFormatter={(value: number) => `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`}
                  width={42}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-line)',
                    borderRadius: '16px',
                    boxShadow: 'var(--shadow-soft)',
                    fontFamily: 'var(--font-sans)',
                    fontSize: '12px',
                  }}
                />
                {goal !== undefined ? <ReferenceLine y={goal} stroke="var(--color-muted)" strokeDasharray="5 5" /> : null}
                <Area
                  type="monotone"
                  dataKey="caloriesTotal"
                  name="Calories"
                  stroke="var(--color-accent)"
                  strokeWidth={3}
                  fill="var(--color-accent-soft)"
                  fillOpacity={0.7}
                  connectNulls={false}
                  activeDot={{ r: 5, fill: 'var(--color-accent)', stroke: 'var(--color-surface)', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {trendDays === 'CUSTOM' && !customTrendValid ? <p role="alert" className="mt-2 rounded-tile bg-accent-soft p-3 text-xs text-ink">Choose a valid date range of at most 366 days. The end date must not precede the start date.</p> : null}
          {trendsQuery.isLoading ? <p role="status" className="mt-2 text-xs text-muted">Loading your recorded nutrition trend…</p> : null}
          {!trendsQuery.isLoading && !trendData.some((day) => day.caloriesTotal !== null) ? <p className="mt-2 rounded-tile bg-screen p-3 text-xs leading-5 text-muted">No calorie history available for this date range.</p> : null}
        </Card>
      </section>

      {todayMeals.length > 0 ? (
        <section aria-labelledby="meals-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 id="meals-title" className="text-xl font-semibold tracking-tight text-ink">
              Additional meals ({today})
            </h2>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">{todayMeals.map((meal) => <MealSummaryRow key={meal.mealId} meal={meal} />)}</div>
        </section>
      ) : null}

      <section aria-labelledby="quick-actions-title">
        <Card>
          <h2 id="quick-actions-title" className="mb-4 text-base font-semibold text-ink">
            Quick actions
          </h2>
          <div className="grid gap-3 md:grid-cols-3">
            <Button
              className="h-12 w-full justify-start"
              icon={Utensils}
              onClick={() => navigate('/meals')}
              variant="accent"
            >
              Log a meal
            </Button>
            <Button
              className="h-12 w-full justify-start"
              icon={TrendingUp}
              onClick={() => navigate('/health')}
              variant="light"
            >
              Track weight &amp; activity
            </Button>
            <Button
              className="h-12 w-full justify-start"
              icon={Flame}
              onClick={() => navigate('/patterns')}
              variant="sand"
            >
              View eating patterns
            </Button>
          </div>
        </Card>
      </section>
    </main>
  )
}

export default Dashboard
