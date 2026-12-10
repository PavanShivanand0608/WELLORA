import { AlertCircle, Clock3, RefreshCw } from 'lucide-react'
import { Card } from '../ui'
import { FoodArt } from '../FoodArt'
import { getDateTimeBoundsInTimezone } from '../../lib/date'
import { useHybridUnplannedMeals } from '../../hooks/useHybridUnplannedMeals'
import type { MealCategory } from '../../types/meal'

const categoryLabels: Record<MealCategory, string> = {
  BREAKFAST: 'Breakfast',
  LUNCH: 'Lunch',
  DINNER: 'Dinner',
  SNACK: 'Snack',
}

function amount(value: number | null | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function statusLabel(status: 'PENDING' | 'READY' | 'FAILED') {
  if (status === 'READY') return 'Saved'
  if (status === 'FAILED') return 'Needs attention'
  return 'Saving details'
}

export function HybridUnplannedMealLog({ dateKey, timeZone, search, mealType }: {
  dateKey: string
  timeZone: string
  search: string
  mealType: MealCategory | 'ALL'
}) {
  const bounds = getDateTimeBoundsInTimezone(dateKey, timeZone)
  const query = useHybridUnplannedMeals({
    ...bounds,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(mealType !== 'ALL' ? { mealType } : {}),
    page: 1,
    limit: 100,
    sort: 'asc',
  })
  const meals = query.data?.meals ?? []

  if (!query.isLoading && !query.error && meals.length === 0) return null

  return (
    <section aria-labelledby="hybrid-meals-title" className="space-y-4">
      <div>
        <h2 id="hybrid-meals-title" className="text-lg font-semibold text-ink">Quick Log entries</h2>
      </div>

      {query.error ? <Card role="alert" className="border border-accent bg-accent-soft/50 text-sm text-ink"><p className="font-semibold">Quick Log entries could not be loaded.</p><p className="mt-1">{query.error instanceof Error ? query.error.message : 'Please try again.'}</p></Card> : null}
      {query.isLoading ? <Card role="status" className="p-6 text-sm text-muted">Loading Quick Log entries…</Card> : null}
      {meals.map((meal) => (
        <Card key={meal.eventId} className="flex min-w-0 flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-16 shrink-0 place-items-center rounded-tile bg-cream p-1"><FoodArt variant="bowl" title={meal.foodName} className="size-full" /></div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-semibold text-ink">{meal.foodName}</h3><span className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-ink">Unplanned</span></div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted"><span>{categoryLabels[meal.mealType]}</span><span className="inline-flex items-center gap-1"><Clock3 aria-hidden="true" className="size-3.5" />{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(meal.loggedAt))}</span><span>{amount(meal.quantity)} × {meal.servingUnit}</span></p>
              {meal.eatingCue ? <p className="mt-1 text-xs text-muted">Cue: {meal.eatingCue.replaceAll('_', ' ').toLowerCase()}</p> : null}
              {meal.context ? <p className="mt-1 truncate text-xs text-muted">{meal.context}</p> : null}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-2 sm:items-end">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${meal.syncStatus === 'READY' ? 'bg-cream text-ink' : 'bg-accent-soft text-ink'}`} role="status">
              {meal.syncStatus === 'FAILED' ? <AlertCircle aria-hidden="true" className="size-3.5" /> : <RefreshCw aria-hidden="true" className="size-3.5" />}
              {statusLabel(meal.syncStatus)}
            </span>
            <p className="text-xs tabular-nums text-muted">{amount(meal.nutrition.calories)} kcal · {amount(meal.nutrition.proteinG)} g protein · {amount(meal.nutrition.carbsG)} g carbs · {amount(meal.nutrition.fatG)} g fat</p>
          </div>
        </Card>
      ))}
    </section>
  )
}
