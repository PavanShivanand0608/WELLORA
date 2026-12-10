import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { fetchMealPlans, type MealPlanCategory, type MealPlanEntry, type MealPlanInput } from '../api/mealPlans'
import { type MealPlanSlot, type SuggestedMealItem, type WeeklyPlanDay } from '../api/personalizedMealPlan'
import { fetchSmartMeals } from '../api/smartMeals'
import { Badge, Button, Card, Input } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useSettings } from '../context/SettingsContext'
import { useMealPlanMutations, useMealPlans } from '../hooks/useMealPlans'
import { useGenerateWeeklyMealPlan, usePersonalizedMealPlan } from '../hooks/usePersonalizedMealPlan'
import { formatDateKey, getDateKeyInTimezone, getDateTimeBoundsInTimezone, getTimeKeyInTimezone, localDateTimeToIso, shiftDateKey } from '../lib/date'
import { hasMealSlotConflict, hasPastPreviewDates, mergeValidCustomizedDays, resolveEffectiveTimeZone } from '../lib/weeklyPlanDates'

const categories: Array<{ value: MealPlanCategory; label: string }> = [
  { value: 'BREAKFAST', label: 'Breakfast' },
  { value: 'LUNCH', label: 'Lunch' },
  { value: 'DINNER', label: 'Dinner' },
  { value: 'SNACK', label: 'Snack' },
]

interface Draft {
  title: string
  mealType: MealPlanCategory
  date: string
  time: string
  notes: string
}

function weekStart(dateKey: string) {
  const day = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()
  return shiftDateKey(dateKey, -((day + 6) % 7))
}

function newDraft(date: string, time: string): Draft {
  return { title: '', mealType: 'BREAKFAST', date, time, notes: '' }
}

function describeError(error: unknown) {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = error.response
    if (response && typeof response === 'object' && 'data' in response) {
      const data = response.data
      if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string') return data.message
    }
  }
  return error instanceof Error ? error.message : 'The plan could not be saved. Please try again.'
}

function scaleSuggestedNutrition(item: SuggestedMealItem, factor: number) {
  const r1 = (val: number | null) => (val === null ? null : Math.round(val * factor * 10) / 10)
  return {
    caloriesKcal: Math.round(item.nutrition.caloriesKcal * factor),
    proteinG: Math.round(item.nutrition.proteinG * factor * 10) / 10,
    carbohydratesG: Math.round(item.nutrition.carbohydratesG * factor * 10) / 10,
    totalFatG: Math.round(item.nutrition.totalFatG * factor * 10) / 10,
    fiberG: Math.round(item.nutrition.fiberG * factor * 10) / 10,
    vitaminA: r1(item.nutrition.vitaminA),
    vitaminC: r1(item.nutrition.vitaminC),
    vitaminD: r1(item.nutrition.vitaminD),
    vitaminE: r1(item.nutrition.vitaminE),
    vitaminB12: r1(item.nutrition.vitaminB12),
    folate: r1(item.nutrition.folate),
    calciumMg: r1(item.nutrition.calciumMg),
    ironMg: r1(item.nutrition.ironMg),
    magnesiumMg: r1(item.nutrition.magnesiumMg),
    potassiumMg: r1(item.nutrition.potassiumMg),
    sodiumMg: r1(item.nutrition.sodiumMg),
    zincMg: r1(item.nutrition.zincMg),
  }
}

function formatMicro(val: number | null, unit: string) {
  return val === null ? 'Not available' : `${val} ${unit}`
}

export default function MealPlanning() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { settings } = useSettings()
  const timezone = resolveEffectiveTimeZone(settings.applicationPreferences.timezone)
  const [mountedAt] = useState(() => new Date())
  const today = getDateKeyInTimezone(mountedAt, timezone)
  const currentTime = getTimeKeyInTimezone(mountedAt, timezone)
  const [weekStartOverride, setWeekStartOverride] = useState<string | null>(null)
  const weekStartDate = weekStartOverride ?? weekStart(today)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [draft, setDraft] = useState(() => newDraft(today, currentTime))
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  // Personalized daily suggestion local state (choice index + serving multiplier + removed slots)
  const [selectedDateForAdd, setSelectedDateForAdd] = useState(today)
  const [slotChoiceIndex, setSlotChoiceIndex] = useState<Partial<Record<MealPlanSlot, number>>>({})
  const [slotServingFactor, setSlotServingFactor] = useState<Partial<Record<MealPlanSlot, number>>>({})
  const [hiddenSlots, setHiddenSlots] = useState<Partial<Record<MealPlanSlot, boolean>>>({})
  const [weeklyPreview, setWeeklyPreview] = useState<WeeklyPlanDay[] | null>(null)
  const [weeklyOffset, setWeeklyOffset] = useState(0)
  const [savingWeek, setSavingWeek] = useState(false)

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => shiftDateKey(weekStartDate, index)), [weekStartDate])
  const defaultPlanDate = today >= days[0]! && today <= days[6]! ? today : days[0]!
  const bounds = useMemo(() => ({
    startDate: getDateTimeBoundsInTimezone(days[0]!, timezone).startDate,
    endDate: getDateTimeBoundsInTimezone(days[6]!, timezone).endDate,
  }), [days, timezone])
  const filters = { ...bounds, page: 1, limit: 100, sort: 'asc' as const }
  const query = useMealPlans(filters)
  const mutations = useMealPlanMutations()
  const personalizedQuery = usePersonalizedMealPlan()
  const generateWeekly = useGenerateWeeklyMealPlan()
  const loggedWeekQuery = useQuery({
    queryKey: ['smart-meal-groups', user?.id, 'meal-plan-status', bounds.startDate, bounds.endDate],
    queryFn: () => fetchSmartMeals({ ...bounds, page: 1, limit: 100 }),
    enabled: Boolean(user),
    staleTime: 15_000,
  })
  const entries = query.data?.mealPlans ?? []
  const loggedMeals = loggedWeekQuery.data?.meals ?? []

  function isPlannedEntryLogged(entry: MealPlanEntry) {
    const entryDate = getDateKeyInTimezone(new Date(entry.plannedFor), timezone)
    const normalizedTitle = entry.title.trim().toLowerCase()
    return loggedMeals.some((group) => {
      const groupDate = getDateKeyInTimezone(new Date(group.loggedAt), timezone)
      if (groupDate !== entryDate || group.mealType !== entry.mealType) return false
      return group.items.some((item) => item.foodName.trim().toLowerCase() === normalizedTitle)
    })
  }

  function clearEditor() {
    setEditorOpen(false)
    setEditingId(null)
    setDraft(newDraft(defaultPlanDate, currentTime))
  }

  function edit(entry: MealPlanEntry) {
    setEditingId(entry.publicId)
    setDraft({
      title: entry.title,
      mealType: entry.mealType,
      date: getDateKeyInTimezone(new Date(entry.plannedFor), timezone),
      time: getTimeKeyInTimezone(new Date(entry.plannedFor), timezone),
      notes: entry.notes ?? '',
    })
    setEditorOpen(true)
    setError('')
    setFeedback('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setFeedback('')
    try {
      const input: MealPlanInput = {
        title: draft.title.trim(),
        mealType: draft.mealType,
        plannedFor: localDateTimeToIso(draft.date, draft.time, timezone),
        notes: draft.notes.trim() || null,
      }
      if (editingId) {
        await mutations.update.mutateAsync({ id: editingId, input })
        setFeedback('Meal plan updated.')
      } else {
        await mutations.create.mutateAsync(input)
        setFeedback('Meal idea added to your plan.')
      }
      clearEditor()
    } catch (cause) {
      setError(describeError(cause))
    }
  }

  async function addSuggestedToPlan(item: SuggestedMealItem, dateKey: string, factor = 1) {
    setError('')
    setFeedback('')
    const scaled = scaleSuggestedNutrition(item, factor)
    const scaledQty = Math.round(item.servingQuantity * factor * 100) / 100
    const duplicate = entries.some((entry) =>
      getDateKeyInTimezone(new Date(entry.plannedFor), timezone) === dateKey
      && entry.mealType === item.mealType
      && entry.title.trim().toLowerCase() === item.name.trim().toLowerCase(),
    )
    if (duplicate) {
      setFeedback(`"${item.name}" is already planned for ${formatDateKey(dateKey, { month: 'short', day: 'numeric' }, timezone)}.`)
      return
    }
    try {
      await mutations.create.mutateAsync({
        title: item.name,
        mealType: item.mealType,
        plannedFor: localDateTimeToIso(dateKey, item.defaultTime, timezone),
        notes: `${scaledQty} ${item.servingUnit} · ~${scaled.caloriesKcal} kcal (P ${scaled.proteinG}g · C ${scaled.carbohydratesG}g · F ${scaled.totalFatG}g)`,
      })
      setFeedback(`Added "${item.name}" to your plan for ${formatDateKey(dateKey, { weekday: 'short', month: 'short', day: 'numeric' }, timezone)}.`)
    } catch (cause) {
      setError(describeError(cause))
    }
  }

  function openInSmartMealLogger(params: {
    title: string
    mealType: MealPlanCategory
    date: string
    time: string
    quantity?: number
    servingUnit?: string
    ingredients?: string[]
    notes?: string
  }) {
    navigate('/meals', { state: { plannedMeal: params } })
  }

  async function handleGenerateWeek(nextOffset = weeklyOffset) {
    setError('')
    setFeedback('')
    try {
      const currentToday = getDateKeyInTimezone(new Date(), timezone)
      const result = await generateWeekly.mutateAsync({ startDate: currentToday, offset: nextOffset })
      setWeeklyPreview(result.days)
      setWeeklyOffset(nextOffset + 1)
    } catch (cause) {
      setError(describeError(cause))
    }
  }

  async function saveGeneratedWeekToPlan() {
    if (!weeklyPreview || savingWeek || weeklyPreview.length === 0) return
    setSavingWeek(true)
    setError('')
    setFeedback('')
    let added = 0
    let skipped = 0
    try {
      const currentToday = getDateKeyInTimezone(new Date(), timezone)
      if (hasPastPreviewDates(weeklyPreview, currentToday)) {
        const refreshed = await generateWeekly.mutateAsync({ startDate: currentToday, offset: weeklyOffset })
        setWeeklyPreview(mergeValidCustomizedDays(refreshed.days, weeklyPreview, currentToday))
        setWeeklyOffset((prev) => prev + 1)
        setFeedback('Your previous preview included past dates, so we updated it to start today while keeping your valid customizations. Review and click Save week to plan again.')
        return
      }

      const firstDate = weeklyPreview[0]!.date
      const lastDate = weeklyPreview[weeklyPreview.length - 1]!.date
      const rangeResponse = await fetchMealPlans({
        startDate: getDateTimeBoundsInTimezone(firstDate, timezone).startDate,
        endDate: getDateTimeBoundsInTimezone(lastDate, timezone).endDate,
        page: 1,
        limit: 200,
        sort: 'asc',
      })
      const existingSlots = rangeResponse.mealPlans.map((entry) => ({
        plannedDateKey: getDateKeyInTimezone(new Date(entry.plannedFor), timezone),
        mealType: entry.mealType,
      }))

      for (const day of weeklyPreview) {
        if (day.date < currentToday) continue
        for (const meal of day.meals) {
          if (hasMealSlotConflict(existingSlots, day.date, meal.mealType)) {
            skipped += 1
            continue
          }
          await mutations.create.mutateAsync({
            title: meal.name,
            mealType: meal.mealType,
            plannedFor: localDateTimeToIso(day.date, meal.defaultTime, timezone),
            notes: `${meal.servingQuantity} ${meal.servingUnit} · ~${meal.nutrition.caloriesKcal} kcal (P ${meal.nutrition.proteinG}g · C ${meal.nutrition.carbohydratesG}g · F ${meal.nutrition.totalFatG}g)`,
          })
          existingSlots.push({ plannedDateKey: day.date, mealType: meal.mealType })
          added += 1
        }
      }
      setFeedback(`Saved ${added} planned meals to your weekly calendar${skipped > 0 ? ` (${skipped} already planned skipped)` : ''}.`)
    } catch (cause) {
      setError(describeError(cause))
    } finally {
      setSavingWeek(false)
    }
  }

  function regenerateWeekDay(dayIndex: number) {
    if (!weeklyPreview || !personalizedQuery.data) return
    setWeeklyPreview((current) => current?.map((day) => {
      if (day.dayIndex !== dayIndex) return day
      const meals = personalizedQuery.data!.slots.flatMap((group) => {
        const pool = [...(group.primary ? [group.primary] : []), ...group.alternatives]
        if (pool.length === 0) return []
        const currentMeal = day.meals.find((m) => m.slot === group.slot)
        const currentIdx = currentMeal ? pool.findIndex((p) => p.id === currentMeal.id) : -1
        return [pool[(currentIdx + 1) % pool.length]!]
      })
      const totals = meals.reduce(
        (acc, meal) => ({
          caloriesKcal: acc.caloriesKcal + meal.nutrition.caloriesKcal,
          proteinG: Math.round((acc.proteinG + meal.nutrition.proteinG) * 10) / 10,
          carbohydratesG: Math.round((acc.carbohydratesG + meal.nutrition.carbohydratesG) * 10) / 10,
          totalFatG: Math.round((acc.totalFatG + meal.nutrition.totalFatG) * 10) / 10,
          fiberG: Math.round((acc.fiberG + meal.nutrition.fiberG) * 10) / 10,
        }),
        { caloriesKcal: 0, proteinG: 0, carbohydratesG: 0, totalFatG: 0, fiberG: 0 },
      )
      return { ...day, meals, totals }
    }) ?? null)
  }

  function replaceWeekMeal(dayIndex: number, slot: MealPlanSlot) {
    if (!weeklyPreview || !personalizedQuery.data) return
    const group = personalizedQuery.data.slots.find((s) => s.slot === slot)
    if (!group) return
    const pool = [...(group.primary ? [group.primary] : []), ...group.alternatives]
    if (pool.length <= 1) return
    setWeeklyPreview((current) => current?.map((day) => {
      if (day.dayIndex !== dayIndex) return day
      const meals = day.meals.map((meal) => {
        if (meal.slot !== slot) return meal
        const idx = pool.findIndex((p) => p.id === meal.id)
        return pool[(idx + 1) % pool.length]!
      })
      const totals = meals.reduce(
        (acc, meal) => ({
          caloriesKcal: acc.caloriesKcal + meal.nutrition.caloriesKcal,
          proteinG: Math.round((acc.proteinG + meal.nutrition.proteinG) * 10) / 10,
          carbohydratesG: Math.round((acc.carbohydratesG + meal.nutrition.carbohydratesG) * 10) / 10,
          totalFatG: Math.round((acc.totalFatG + meal.nutrition.totalFatG) * 10) / 10,
          fiberG: Math.round((acc.fiberG + meal.nutrition.fiberG) * 10) / 10,
        }),
        { caloriesKcal: 0, proteinG: 0, carbohydratesG: 0, totalFatG: 0, fiberG: 0 },
      )
      return { ...day, meals, totals }
    }) ?? null)
  }

  const personalized = personalizedQuery.data
  const activeDailySuggestions = useMemo(() => {
    if (!personalized?.assessmentComplete) return []
    return personalized.slots.flatMap((group) => {
      if (hiddenSlots[group.slot]) return []
      const pool = [...(group.primary ? [group.primary] : []), ...group.alternatives]
      if (pool.length === 0) return []
      const idx = (slotChoiceIndex[group.slot] ?? 0) % pool.length
      const chosen = pool[idx]!
      const factor = slotServingFactor[group.slot] ?? 1
      return [{ group, pool, chosen, factor, scaled: scaleSuggestedNutrition(chosen, factor) }]
    })
  }, [personalized, hiddenSlots, slotChoiceIndex, slotServingFactor])

  const plannedDailyTotals = useMemo(() => {
    return activeDailySuggestions.reduce(
      (acc, entry) => ({
        caloriesKcal: acc.caloriesKcal + entry.scaled.caloriesKcal,
        proteinG: Math.round((acc.proteinG + entry.scaled.proteinG) * 10) / 10,
        carbohydratesG: Math.round((acc.carbohydratesG + entry.scaled.carbohydratesG) * 10) / 10,
        totalFatG: Math.round((acc.totalFatG + entry.scaled.totalFatG) * 10) / 10,
        fiberG: Math.round((acc.fiberG + entry.scaled.fiberG) * 10) / 10,
      }),
      { caloriesKcal: 0, proteinG: 0, carbohydratesG: 0, totalFatG: 0, fiberG: 0 },
    )
  }, [activeDailySuggestions])

  const pending = mutations.create.isPending || mutations.update.isPending

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Meal planning</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Personalized meal ideas and weekly planning based on your wellness assessment. Planned meals stay separate from logged intake.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="min-h-11"
            disabled={!personalized?.assessmentComplete || generateWeekly.isPending}
            icon={Sparkles}
            loading={generateWeekly.isPending}
            onClick={() => void handleGenerateWeek()}
            variant="sand"
          >
            Generate my weekly meal plan
          </Button>
          <Button
            className="min-h-11"
            icon={Plus}
            onClick={() => {
              setEditingId(null)
              setDraft(newDraft(defaultPlanDate, currentTime))
              setEditorOpen(true)
              setError('')
              setFeedback('')
            }}
            variant="dark"
          >
            Plan a meal
          </Button>
        </div>
      </header>

      {feedback ? <p role="status" className="rounded-tile bg-accent-soft px-4 py-3 text-sm text-ink">{feedback}</p> : null}
      {error ? <p role="alert" className="rounded-tile border border-accent bg-surface px-4 py-3 text-sm text-ink">{error}</p> : null}

      {/* Assessment-based Personalization & Suggested Meals */}
      <section aria-labelledby="suggested-meals-title" className="space-y-4">
        <Card className="space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="suggested-meals-title" className="text-lg font-semibold text-ink">Suggested meals for you</h2>
              <p className="mt-1 text-xs text-muted">
                {personalized?.assessmentComplete
                  ? `Tailored to your ${personalized.profileSummary.dailyCalorieTargetKcal?.toLocaleString() ?? '—'} kcal daily target (${personalized.profileSummary.foodStyle.replaceAll('_', ' ').toLowerCase()})`
                  : 'Complete your wellness assessment to unlock personalized meal suggestions.'}
              </p>
            </div>
            {personalized?.assessmentComplete ? (
              <label className="flex items-center gap-2 text-xs text-muted">
                <span>Add to day</span>
                <select
                  aria-label="Target day for adding suggested meals"
                  className="min-h-9 rounded-tile border border-line bg-surface px-2.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  value={days.includes(selectedDateForAdd) ? selectedDateForAdd : defaultPlanDate}
                  onChange={(event) => setSelectedDateForAdd(event.target.value)}
                >
                  {days.map((day) => (
                    <option key={day} value={day}>
                      {formatDateKey(day, { weekday: 'short', month: 'short', day: 'numeric' }, timezone)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {personalizedQuery.isLoading ? <p role="status" className="text-sm text-muted">Loading personalized meal suggestions…</p> : null}
          {personalizedQuery.error ? <p role="alert" className="text-sm text-ink">{describeError(personalizedQuery.error)}</p> : null}

          {personalized?.medicalGuidanceNote ? (
            <p className="rounded-tile border border-accent/60 bg-accent-soft/50 p-3 text-xs leading-5 text-ink">
              {personalized.medicalGuidanceNote}
            </p>
          ) : null}

          {personalized && !personalized.assessmentComplete ? (
            <div className="rounded-tile border border-dashed border-line bg-screen p-5 text-center">
              <p className="text-sm font-semibold text-ink">Your wellness assessment is incomplete</p>
              <p className="mt-1 text-xs text-muted">
                Still needed: {personalized.missingFields.length ? personalized.missingFields.join(', ') : 'assessment details'}.
              </p>
              <Button className="mt-4 min-h-10" onClick={() => navigate('/onboarding')} variant="dark">
                Complete wellness assessment
              </Button>
            </div>
          ) : null}

          {personalized?.assessmentComplete ? (
            <>
              <div className="grid gap-3 rounded-tile bg-screen p-3.5 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Daily target</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{personalized.profileSummary.dailyCalorieTargetKcal?.toLocaleString() ?? '—'} kcal</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Planned total</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{plannedDailyTotals.caloriesKcal.toLocaleString()} kcal</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Protein</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{plannedDailyTotals.proteinG} g</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Carbohydrates</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{plannedDailyTotals.carbohydratesG} g</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Fat · Fiber</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{plannedDailyTotals.totalFatG} g · {plannedDailyTotals.fiberG} g</p>
                </div>
              </div>

              {(personalized.profileSummary.allergies.length > 0 || personalized.profileSummary.foodsToAvoid.length > 0) ? (
                <p className="text-xs text-muted">
                  Filtering out: {[...personalized.profileSummary.allergies, ...personalized.profileSummary.foodsToAvoid].join(', ')}.
                </p>
              ) : null}

              <div className="grid gap-3 lg:grid-cols-2">
                {activeDailySuggestions.map(({ group, pool, chosen, factor, scaled }) => {
                  const targetDay = days.includes(selectedDateForAdd) ? selectedDateForAdd : defaultPlanDate
                  const scaledQty = Math.round(chosen.servingQuantity * factor * 100) / 100
                  return (
                    <article key={group.slot} className="space-y-3 rounded-tile border border-line bg-screen p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                              {group.slotLabel} · {chosen.targetSharePercent}%
                            </span>
                            <Badge variant="regular">Estimated portion nutrition</Badge>
                          </div>
                          <h3 className="mt-1 text-base font-semibold text-ink">{chosen.name}</h3>
                          <p className="mt-1 text-xs leading-5 text-muted">{chosen.description}</p>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-muted">
                          <Clock3 aria-hidden="true" className="size-3.5" />
                          {chosen.prepTimeMinutes} min
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-2.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">Serving: {scaledQty} {chosen.servingUnit}</span>
                          <div className="inline-flex items-center gap-1">
                            <button
                              aria-label={`Decrease ${chosen.name} serving`}
                              className="grid size-7 place-items-center rounded-md border border-line bg-screen text-ink hover:bg-cream"
                              onClick={() => setSlotServingFactor((prev) => ({ ...prev, [group.slot]: Math.max(0.5, Math.round((factor - 0.25) * 100) / 100) }))}
                              type="button"
                            >
                              -
                            </button>
                            <button
                              aria-label={`Increase ${chosen.name} serving`}
                              className="grid size-7 place-items-center rounded-md border border-line bg-screen text-ink hover:bg-cream"
                              onClick={() => setSlotServingFactor((prev) => ({ ...prev, [group.slot]: Math.min(2.5, Math.round((factor + 0.25) * 100) / 100) }))}
                              type="button"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums text-ink">{scaled.caloriesKcal} kcal</span>
                      </div>

                      <div className="grid grid-cols-4 gap-2 text-center text-xs">
                        <div className="rounded-lg bg-surface p-2"><p className="text-[10px] text-muted">Protein</p><p className="font-semibold text-ink">{scaled.proteinG} g</p></div>
                        <div className="rounded-lg bg-surface p-2"><p className="text-[10px] text-muted">Carbs</p><p className="font-semibold text-ink">{scaled.carbohydratesG} g</p></div>
                        <div className="rounded-lg bg-surface p-2"><p className="text-[10px] text-muted">Fat</p><p className="font-semibold text-ink">{scaled.totalFatG} g</p></div>
                        <div className="rounded-lg bg-surface p-2"><p className="text-[10px] text-muted">Fiber</p><p className="font-semibold text-ink">{scaled.fiberG} g</p></div>
                      </div>

                      <details className="rounded-lg border border-line bg-surface p-2.5 text-xs">
                        <summary className="cursor-pointer font-medium text-ink">View ingredients, instructions &amp; micronutrients</summary>
                        <div className="mt-2.5 space-y-2.5">
                          <div>
                            <p className="font-semibold text-ink">Ingredients</p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
                              {chosen.ingredients.map((ing) => <li key={ing.name}>{ing.name} ({ing.amount})</li>)}
                            </ul>
                          </div>
                          <div>
                            <p className="font-semibold text-ink">Preparation</p>
                            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-muted">
                              {chosen.instructions.map((step) => <li key={step}>{step}</li>)}
                            </ol>
                          </div>
                          <div>
                            <p className="font-semibold text-ink">Vitamins &amp; minerals</p>
                            <p className="mt-1 text-muted">
                              Vitamin A: {formatMicro(scaled.vitaminA, 'µg')} · Vitamin C: {formatMicro(scaled.vitaminC, 'mg')} · Vitamin D: {formatMicro(scaled.vitaminD, 'µg')} · Vitamin B12: {formatMicro(scaled.vitaminB12, 'µg')} · Folate: {formatMicro(scaled.folate, 'µg')} · Calcium: {formatMicro(scaled.calciumMg, 'mg')} · Iron: {formatMicro(scaled.ironMg, 'mg')} · Potassium: {formatMicro(scaled.potassiumMg, 'mg')} · Sodium: {formatMicro(scaled.sodiumMg, 'mg')}
                            </p>
                          </div>
                        </div>
                      </details>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          className="min-h-9 px-3 text-xs"
                          disabled={mutations.create.isPending}
                          icon={Plus}
                          onClick={() => void addSuggestedToPlan(chosen, targetDay, factor)}
                          variant="dark"
                        >
                          Add to plan
                        </Button>
                        {pool.length > 1 ? (
                          <Button
                            className="min-h-9 px-3 text-xs"
                            icon={RefreshCw}
                            onClick={() => setSlotChoiceIndex((prev) => ({ ...prev, [group.slot]: ((prev[group.slot] ?? 0) + 1) % pool.length }))}
                            variant="sand"
                          >
                            Replace suggestion
                          </Button>
                        ) : null}
                        <Button
                          className="min-h-9 px-3 text-xs"
                          icon={Utensils}
                          onClick={() => openInSmartMealLogger({
                            title: chosen.name,
                            mealType: chosen.mealType,
                            date: targetDay,
                            time: chosen.defaultTime,
                            quantity: scaledQty,
                            servingUnit: chosen.servingUnit,
                            ingredients: chosen.ingredients.map((i) => i.name),
                          })}
                          variant="light"
                        >
                          Log this meal
                        </Button>
                        <Button
                          className="min-h-9 px-2.5 text-xs"
                          onClick={() => setHiddenSlots((prev) => ({ ...prev, [group.slot]: true }))}
                          variant="light"
                        >
                          Remove
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>

              {Object.values(hiddenSlots).some(Boolean) ? (
                <Button className="min-h-9 px-3 text-xs" onClick={() => setHiddenSlots({})} variant="light">
                  Restore removed meal slots
                </Button>
              ) : null}

              <p className="text-[11px] leading-5 text-muted">{personalized.disclaimer}</p>
            </>
          ) : null}
        </Card>

        {weeklyPreview ? (
          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-ink">Generated 7-day meal plan</h2>
                <p className="mt-1 text-xs text-muted">Review or customize days before saving to your weekly calendar.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-10 px-3 text-xs" disabled={savingWeek} loading={savingWeek} onClick={() => void saveGeneratedWeekToPlan()} variant="dark">
                  Save week to plan
                </Button>
                <Button className="min-h-10 px-3 text-xs" disabled={savingWeek} onClick={() => setWeeklyPreview(null)} variant="light">
                  Close preview
                </Button>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {weeklyPreview.map((day) => (
                <section key={day.date} className="space-y-2.5 rounded-tile border border-line bg-screen p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">{formatDateKey(day.date, { weekday: 'short', month: 'short', day: 'numeric' }, timezone)}</h3>
                      <p className="text-[11px] text-muted">{day.totals.caloriesKcal} kcal · P {day.totals.proteinG}g · C {day.totals.carbohydratesG}g · F {day.totals.totalFatG}g</p>
                    </div>
                    <Button className="min-h-8 px-2.5 text-[11px]" icon={RefreshCw} onClick={() => regenerateWeekDay(day.dayIndex)} variant="light">
                      Regenerate day
                    </Button>
                  </div>
                  <ul className="space-y-2">
                    {day.meals.map((meal) => (
                      <li key={`${day.date}-${meal.slot}`} className="rounded-lg border border-line bg-surface p-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{meal.slotLabel}</span>
                            <p className="font-medium text-ink">{meal.name}</p>
                            <p className="text-[11px] text-muted">{meal.servingQuantity} {meal.servingUnit} · ~{meal.nutrition.caloriesKcal} kcal</p>
                          </div>
                          <button
                            aria-label={`Replace ${meal.name}`}
                            className="rounded-md px-2 py-1 text-[11px] font-medium text-ink hover:bg-cream"
                            onClick={() => replaceWeekMeal(day.dayIndex, meal.slot)}
                            type="button"
                          >
                            Replace
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </Card>
        ) : null}
      </section>

      {/* Existing Weekly Calendar */}
      <Card className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-tile bg-accent-soft text-ink">
              <CalendarDays aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="font-semibold text-ink">Your week</h2>
              <p className="mt-1 text-xs text-muted">Dates shown in {timezone}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button className="min-h-10 px-3 text-xs" icon={ChevronLeft} onClick={() => setWeekStartOverride(shiftDateKey(weekStartDate, -7))} variant="light">Previous week</Button>
            <Button className="min-h-10 px-3 text-xs" onClick={() => setWeekStartOverride(null)} variant="light">This week</Button>
            <Button className="min-h-10 px-3 text-xs" icon={ChevronRight} onClick={() => setWeekStartOverride(shiftDateKey(weekStartDate, 7))} variant="light">Next week</Button>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">{formatDateKey(days[0]!, { month: 'long', day: 'numeric' }, timezone)} – {formatDateKey(days[6]!, { month: 'long', day: 'numeric', year: 'numeric' }, timezone)}</p>

        {editorOpen ? <form className="mt-5 rounded-tile border border-line bg-screen p-4" onSubmit={save}>
          <h3 className="mb-3 text-sm font-semibold text-ink">{editingId ? 'Edit planned meal' : 'Add a meal idea'}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Input className="xl:col-span-2" label="Meal idea" placeholder="e.g. Vegetable dosa" maxLength={180} required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} variant="light" />
            <label className="grid gap-1.5 text-sm font-medium text-ink">Meal category<select className="min-h-11 rounded-tile border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={draft.mealType} onChange={(event) => setDraft({ ...draft, mealType: event.target.value as MealPlanCategory })}>{categories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
            <Input label="Date" type="date" required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} variant="light" />
            <Input label="Time" type="time" required value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} variant="light" />
            <Input className="sm:col-span-2 xl:col-span-5" label="Notes · optional" placeholder="Anything to prepare or remember" maxLength={1000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} variant="light" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2"><Button className="min-h-11" disabled={pending} loading={pending} type="submit" variant="dark">{editingId ? 'Save changes' : 'Add to plan'}</Button><Button className="min-h-11" disabled={pending} onClick={clearEditor} variant="light">Cancel</Button></div>
        </form> : null}

        {query.isLoading ? <p role="status" className="mt-5 text-sm text-muted">Loading your meal plans…</p> : null}
        {query.error ? <p role="alert" className="mt-5 text-sm text-ink">{describeError(query.error)}</p> : null}
        {!query.isLoading && !query.error && entries.length === 0 ? <div className="mt-5 rounded-tile border border-dashed border-line bg-screen p-6 text-center"><ClipboardList aria-hidden="true" className="mx-auto size-7 text-muted" /><p className="mt-2 text-sm font-medium text-ink">No plans for this week yet</p><p className="mt-1 text-xs text-muted">Add a meal idea or use the personalized suggestions above. Planned items stay separate from your meal journal.</p></div> : null}

        <div className="mt-5 grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {days.map((day) => {
            const dayEntries = entries.filter((entry) => getDateKeyInTimezone(new Date(entry.plannedFor), timezone) === day)
            return <section key={day} aria-label={formatDateKey(day, { weekday: 'long', month: 'short', day: 'numeric' }, timezone)} className="min-w-0 rounded-tile border border-line bg-screen p-3">
              <h3 className="text-sm font-semibold text-ink">{formatDateKey(day, { weekday: 'long', month: 'short', day: 'numeric' }, timezone)}{day === today ? <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold">Today</span> : null}</h3>
              {dayEntries.length === 0 ? <p className="mt-3 text-xs text-muted">Nothing planned</p> : <ul className="mt-3 space-y-2">{dayEntries.map((entry) => {
                const entryLogged = isPlannedEntryLogged(entry)
                const entryDate = getDateKeyInTimezone(new Date(entry.plannedFor), timezone)
                const entryTime = getTimeKeyInTimezone(new Date(entry.plannedFor), timezone)
                return <li key={entry.publicId} className="rounded-tile border border-line bg-surface p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-ink">{entry.title}</p>
                      <p className="mt-1 text-xs text-muted">{categories.find((category) => category.value === entry.mealType)?.label} · {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(new Date(entry.plannedFor))}</p>
                      {entry.notes ? <p className="mt-2 break-words text-xs leading-5 text-muted">{entry.notes}</p> : null}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-medium ${entryLogged ? 'bg-accent-soft text-ink' : 'bg-cream text-muted'}`}>
                          {entryLogged ? 'Logged' : 'Planned · not logged'}
                        </span>
                        <button
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-screen px-2.5 py-1 text-[10px] font-semibold text-ink hover:bg-cream"
                          onClick={() => openInSmartMealLogger({
                            title: entry.title,
                            mealType: entry.mealType,
                            date: entryDate,
                            time: entryTime,
                            notes: entry.notes ?? undefined,
                          })}
                          type="button"
                        >
                          <Utensils aria-hidden="true" className="size-3" />
                          Log this meal
                        </button>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button aria-label={`Edit ${entry.title}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => edit(entry)} type="button"><Pencil aria-hidden="true" className="size-4" /></button>
                      {deleteId === entry.publicId ? <><Button className="min-h-9 px-2 text-[10px]" disabled={mutations.remove.isPending} onClick={async () => { setError(''); try { await mutations.remove.mutateAsync(entry.publicId); setDeleteId(null); setFeedback('Meal plan deleted.') } catch (cause) { setError(describeError(cause)) } }} variant="sand">Confirm</Button><Button className="min-h-9 px-2 text-[10px]" onClick={() => setDeleteId(null)} variant="light">Keep</Button></> : <button aria-label={`Delete ${entry.title}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setDeleteId(entry.publicId)} type="button"><Trash2 aria-hidden="true" className="size-4" /></button>}
                    </div>
                  </div>
                </li>
              })}</ul>}
            </section>
          })}
        </div>
      </Card>
    </div>
  )
}
