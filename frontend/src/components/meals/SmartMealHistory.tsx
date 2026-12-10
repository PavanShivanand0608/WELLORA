import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Pencil, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { deleteSmartMeal, fetchSmartMealSyncFailures, fetchSmartMeals, retrySmartMealSync, type SmartMealRecord } from '../../api/smartMeals'
import { getDateTimeBoundsInTimezone } from '../../lib/date'
import { coreNutrients, detailNutrients, formatSmartNutrient, summarizeSmartNutrition } from '../../lib/smartNutrition'
import type { MealCategory } from '../../types/meal'
import { Button, Card } from '../ui'
import { SmartMealEditDialog } from './SmartMealEditDialog'

const labels: Record<MealCategory, string> = { BREAKFAST: 'Breakfast', LUNCH: 'Lunch', DINNER: 'Dinner', SNACK: 'Snacks' }
const amount = (value: unknown, unit = '') => typeof value === 'number' && Number.isFinite(value) ? `${Number(value.toFixed(1))}${unit ? ` ${unit}` : ''}` : 'Not estimated'

function statusBadgeClass(status: SmartMealRecord['items'][number]['nutritionStatus']) {
  if (status === 'VERIFIED_SOURCE') return 'bg-accent-soft text-ink'
  if (status === 'LLM_ESTIMATED') return 'bg-cream text-ink'
  return 'bg-screen text-muted'
}

export function SmartMealHistory({ dateKey, timeZone, mealType, search }: { dateKey: string; timeZone: string; mealType: MealCategory | 'ALL'; search: string }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<SmartMealRecord | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState<SmartMealRecord | null>(null)
  const [deleteAttempts, setDeleteAttempts] = useState<Record<string, { revision: number; key: string }>>({})
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const range = getDateTimeBoundsInTimezone(dateKey, timeZone)
  const query = useQuery({
    queryKey: ['smart-meal-groups', user?.id, dateKey, mealType, search],
    queryFn: () => fetchSmartMeals({ ...range, ...(mealType !== 'ALL' ? { mealType } : {}), ...(search.trim() ? { search: search.trim() } : {}), page: 1, limit: 100 }),
    enabled: Boolean(user),
    staleTime: 10_000,
    refetchInterval: (current) => current.state.data?.meals.some((meal) => meal.syncStatus === 'PENDING') ? 5_000 : false,
  })
  const meals = query.data?.meals ?? []
  const failuresQuery = useQuery({
    queryKey: ['smart-meal-sync-failures', user?.id],
    queryFn: fetchSmartMealSyncFailures,
    enabled: Boolean(user),
    staleTime: 5_000,
    refetchInterval: 10_000,
  })

  async function removeMeal(meal: SmartMealRecord) {
    setBusyId(meal.publicId); setActionError('')
    try {
      const attempt = deleteAttempts[meal.publicId]?.revision === meal.revision
        ? deleteAttempts[meal.publicId]!
        : { revision: meal.revision, key: crypto.randomUUID() }
      setDeleteAttempts((current) => ({ ...current, [meal.publicId]: attempt }))
      await deleteSmartMeal(meal.publicId, meal.revision, attempt.key)
      setDeleteAttempts((current) => { const next = { ...current }; delete next[meal.publicId]; return next })
      setActionMessage('Meal deleted.')
      setConfirmingDelete(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-groups'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-sync-failures'] }),
        queryClient.invalidateQueries({ queryKey: ['meals'] }),
        queryClient.invalidateQueries({ queryKey: ['postgres-health'] }),
      ])
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'The meal could not be deleted.') }
    finally { setBusyId(null) }
  }

  async function retrySync(publicId: string) {
    setBusyId(publicId); setActionError('')
    try {
      await retrySmartMealSync(publicId)
      setActionMessage('Retry started. Your meal details are being updated.')
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['smart-meal-groups'] }), queryClient.invalidateQueries({ queryKey: ['smart-meal-sync-failures'] })])
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'We could not retry right now. Please try again.') }
    finally { setBusyId(null) }
  }

  return (
    <section aria-labelledby="smart-meal-history-title" className="space-y-4">
      <div><h2 id="smart-meal-history-title" className="text-lg font-semibold text-ink">Saved meals</h2></div>
      {query.isLoading ? <Card role="status" className="p-5 text-sm text-muted">Loading saved meals…</Card> : null}
      {query.error ? <Card role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-line bg-cream/60 p-4 text-sm text-ink"><div><p className="font-semibold">Saved meals could not be loaded.</p><p className="mt-1">{query.error instanceof Error ? query.error.message : 'Please try again.'}</p></div><Button type="button" variant="light" icon={RefreshCw} onClick={() => void query.refetch()}>Retry</Button></Card> : null}
      {!query.isLoading && !query.error && meals.length === 0 ? <Card className="p-5 text-sm text-muted">No meals recorded for this date.</Card> : null}
      {actionMessage ? <p role="status" className="rounded-lg bg-cream p-3 text-sm text-ink">{actionMessage}</p> : null}
      {actionError ? <p role="alert" className="rounded-lg border border-accent bg-accent-soft p-3 text-sm text-ink">{actionError}</p> : null}
      {failuresQuery.data?.failures.map((failure) => <Card key={`${failure.publicId}:${failure.revision}`} className="flex flex-col gap-3 border border-accent/40 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-semibold text-ink">Meal details updating</p><p className="mt-1 text-xs text-muted">Attempt {failure.attempts} failed</p></div>
        <Button type="button" variant="sand" icon={RefreshCw} loading={busyId === failure.publicId} disabled={busyId === failure.publicId} onClick={() => void retrySync(failure.publicId)}>Retry</Button>
      </Card>)}
      {meals.map((meal) => {
        const { totals } = summarizeSmartNutrition(meal.items.map((item) => item.nutrition))
        return <Card key={meal.publicId} className="space-y-4 p-4 sm:p-5">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-ink">{labels[meal.mealType]} · {meal.items.length} {meal.items.length === 1 ? 'item' : 'items'}</h3>
                <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-semibold text-ink">{meal.logType === 'UNPLANNED' ? 'Quick Log' : 'Regular'}</span>
              </div>
              <p className="mt-1 text-xs text-muted">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(meal.loggedAt))}{meal.notes ? ` · ${meal.notes}` : ''}</p>
              {meal.logType === 'UNPLANNED' && (meal.eatingCue || meal.hungerLevel || meal.moodBefore || meal.moodAfter || meal.context) ? <p className="mt-1 text-xs text-muted">
                {[
                  meal.eatingCueDetail ? `Cue: ${meal.eatingCueDetail.replaceAll('_', ' ').toLowerCase()}` : meal.eatingCue ? `Cue: ${meal.eatingCue.replaceAll('_', ' ').toLowerCase()}` : null,
                  meal.hungerLevel != null ? `Hunger ${meal.hungerLevel}/5` : null,
                  meal.moodBefore ? `Before: ${meal.moodBefore}` : null,
                  meal.moodAfter ? `After: ${meal.moodAfter}` : null,
                  meal.context ? `Context: ${meal.context}` : null,
                ].filter(Boolean).join(' · ')}
              </p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold tabular-nums text-ink">{totals.caloriesKcal == null ? 'Calories unavailable' : `${amount(totals.caloriesKcal)} kcal`}</span>
              <Button type="button" variant="light" icon={Pencil} disabled={busyId === meal.publicId} onClick={() => setEditing(meal)}>Edit</Button>
              <Button type="button" variant="light" icon={Trash2} disabled={busyId === meal.publicId} onClick={() => setConfirmingDelete(meal)}>Delete</Button>
              {meal.syncStatus === 'FAILED' ? <Button type="button" variant="sand" icon={RefreshCw} loading={busyId === meal.publicId} onClick={() => void retrySync(meal.publicId)}>Retry sync</Button> : null}
            </div>
          </header>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-cream/60 p-3 text-xs sm:grid-cols-4">
            {coreNutrients.map(([key, label, unit]) => (
              <div key={key}>
                <span className="block text-[10px] uppercase tracking-wide text-muted">{label}</span>
                <span className="font-semibold tabular-nums text-ink">{formatSmartNutrient(totals[key])}{totals[key] == null ? '' : ` ${unit}`}</span>
              </div>
            ))}
          </div>

          <div className="divide-y divide-line">{meal.items.map((item) => <article key={item.mealPublicId} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-medium text-ink">{item.foodName}</h4>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(item.nutritionStatus)}`}>
                    {item.nutritionStatus === 'VERIFIED_SOURCE' ? 'Verified nutrition' : item.nutritionStatus === 'LLM_ESTIMATED' ? 'Estimated nutrition' : 'Nutrition not set'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">{amount(item.quantity)} {item.servingUnit}</p>
                {item.estimate ? <div className="mt-2 flex items-start gap-2 rounded-lg bg-accent-soft/50 p-2 text-xs text-ink"><Sparkles aria-hidden="true" className="mt-0.5 size-3.5 shrink-0"/><div><p>Estimated nutrition — not a verified food label.</p>{item.estimate.assumptions?.length ? <p className="mt-1">Assumptions: {item.estimate.assumptions.join('; ')}</p> : null}{item.estimate.uncertaintyNote ? <p className="mt-1">{item.estimate.uncertaintyNote}</p> : null}</div></div> : null}
              </div>
              <p className="text-xs tabular-nums text-muted">{amount(item.nutrition.caloriesKcal, 'kcal')} · P {amount(item.nutrition.proteinG, 'g')} · C {amount(item.nutrition.carbohydratesG, 'g')} · F {amount(item.nutrition.totalFatG, 'g')}</p>
            </div>
            <details className="rounded-lg border border-line bg-screen/50 p-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Additional nutrition details ({detailNutrients.length})</summary>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                {detailNutrients.map(([key, label, unit]) => {
                  const value = item.nutrition[key]
                  return <div key={key} className="rounded bg-surface p-2"><p className="text-[10px] uppercase tracking-wide text-muted">{label}</p><p className="mt-0.5 font-medium tabular-nums text-ink">{formatSmartNutrient(value)}{value == null ? '' : ` ${unit}`}</p></div>
                })}
              </div>
            </details>
          </article>)}</div>
        </Card>
      })}
      {editing ? <SmartMealEditDialog meal={editing} timeZone={timeZone} onClose={() => { setEditing(null); void query.refetch() }} /> : null}
      {confirmingDelete ? <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="smart-meal-delete-title" className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-card"><h3 id="smart-meal-delete-title" className="text-lg font-semibold text-ink">Delete this meal?</h3><p className="mt-2 text-sm leading-6 text-muted">This removes the meal from your history and daily nutrition totals.</p>{actionError ? <p role="alert" className="mt-3 text-sm text-accent">{actionError}</p> : null}<div className="mt-5 flex justify-end gap-2"><Button type="button" variant="light" disabled={busyId === confirmingDelete.publicId} onClick={() => setConfirmingDelete(null)}>Cancel</Button><Button type="button" variant="dark" icon={Trash2} loading={busyId === confirmingDelete.publicId} onClick={() => void removeMeal(confirmingDelete)}>Delete meal</Button></div></section></div> : null}
    </section>
  )
}
