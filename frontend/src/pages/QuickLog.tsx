import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Apple,
  AlertCircle,
  ArrowLeft,
  Brain,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Coffee,
  Heart,
  Gauge,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Users,
  Utensils,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FoodArt } from '../components/FoodArt'
import { Badge, Button, Card, Chip, Input } from '../components/ui'
import { useSettings } from '../context/SettingsContext'
import { ApiRequestError } from '../api/client'
import { getDateKeyInTimezone, getTimeKeyInTimezone, localDateTimeToIso } from '../lib/date'
import { useCreateHybridUnplannedMeal, useFoodCatalogSearch } from '../hooks/useHybridUnplannedMeals'
import type { PostgresFoodItem } from '../api/postgres'
import type { EatingCue, EatingCueDetail, HungerLevel, MealCategory } from '../types/meal'

interface QuickLogValues {
  mealType: MealCategory | ''
  date: string
  time: string
  quantity: string
  eatingCue: EatingCueDetail | 'OVERATE' | ''
  hungerLevel: HungerLevel | null
  moodBefore: string
  moodAfter: string
  notes: string
  context: string
}

type QuickLogErrors = Partial<Record<keyof QuickLogValues, string>> & { foodId?: string }
type QuickLogErrorField = keyof QuickLogValues | 'foodId'

interface CueOption {
  value: EatingCueDetail | 'OVERATE'
  label: string
  icon: LucideIcon
  canonicalCue: EatingCue
}

const cueOptions: CueOption[] = [
  { value: 'PHYSICAL_HUNGER', label: 'Physical hunger', icon: Apple, canonicalCue: 'HUNGRY' },
  { value: 'CRAVINGS', label: 'Cravings', icon: Sparkles, canonicalCue: 'CRAVING' },
  { value: 'OVERATE', label: 'Overate', icon: Gauge, canonicalCue: 'OVERATE' },
  { value: 'STRESS', label: 'Stress', icon: Brain, canonicalCue: 'JUST_BECAUSE' },
  { value: 'BOREDOM', label: 'Boredom', icon: Coffee, canonicalCue: 'JUST_BECAUSE' },
  { value: 'EMOTIONAL_EATING', label: 'Emotional eating', icon: Heart, canonicalCue: 'JUST_BECAUSE' },
  { value: 'SOCIAL_OCCASION', label: 'Social occasion', icon: Users, canonicalCue: 'JUST_BECAUSE' },
  { value: 'CONVENIENCE', label: 'Convenience', icon: Clock3, canonicalCue: 'JUST_BECAUSE' },
  { value: 'OTHER', label: 'Other', icon: CircleHelp, canonicalCue: 'JUST_BECAUSE' },
]

const hungerOptions: Array<{ value: HungerLevel; label: string }> = [
  { value: 1, label: 'Not hungry' },
  { value: 2, label: 'Slightly hungry' },
  { value: 3, label: 'Moderately hungry' },
  { value: 4, label: 'Very hungry' },
  { value: 5, label: 'Extremely hungry' },
]

const mealCategories: Array<{ value: MealCategory; label: string }> = [
  { value: 'BREAKFAST', label: 'Breakfast' },
  { value: 'LUNCH', label: 'Lunch' },
  { value: 'DINNER', label: 'Dinner' },
  { value: 'SNACK', label: 'Snack' },
]

const moods = ['Calm', 'Content', 'Happy', 'Neutral', 'Stressed', 'Low', 'Other']

function initialValues(timeZone = 'UTC'): QuickLogValues {
  const now = new Date()
  return {
    mealType: '',
    date: getDateKeyInTimezone(now, timeZone),
    time: getTimeKeyInTimezone(now, timeZone),
    quantity: '1',
    eatingCue: '',
    hungerLevel: null,
    moodBefore: '',
    moodAfter: '',
    notes: '',
    context: '',
  }
}

function validate(values: QuickLogValues, selectedFood: PostgresFoodItem | null, timeZone: string): QuickLogErrors {
  const errors: QuickLogErrors = {}
  if (!selectedFood) errors.foodId = 'Choose a food from the available catalog search results.'
  else if (selectedFood.nutritionSource.status !== 'VERIFIED_SOURCE') {
    errors.foodId = 'Quick Log requires nutrition values from a verified source. Choose a verified catalog food.'
  }
  if (!values.mealType) errors.mealType = 'Choose a meal category.'
  if (!values.date) errors.date = 'Choose the meal date.'
  if (!values.time) errors.time = 'Choose the meal time.'
  if (values.date && values.time) {
    try {
      localDateTimeToIso(values.date, values.time, timeZone)
    } catch (error) {
      errors.time = error instanceof Error ? error.message : 'Choose a valid local meal time.'
    }
  }

  const quantity = Number(values.quantity)
  if (!values.quantity.trim() || !Number.isFinite(quantity) || quantity < 0.5 || !Number.isInteger(quantity * 2)) {
    errors.quantity = 'Portion size must be 0.5–100,000 servings in 0.5-serving steps.'
  }
  if (!values.eatingCue) errors.eatingCue = 'Choose what influenced this meal.'
  if (!values.hungerLevel) errors.hungerLevel = 'Choose a hunger level.'
  return errors
}

const controlClassName = 'min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent'

interface SubmissionAttempt {
  fingerprint: string
  idempotencyKey: string
}

function nutritionSourceLabel(food: PostgresFoodItem) {
  const source = food.nutritionSource
  if (source.status === 'VERIFIED_SOURCE' && source.name) return `Verified source: ${source.name}`
  if (source.status === 'USER_ENTERED') return 'User-entered values · not independently verified'
  return 'Nutrition source unknown'
}

function QuickLog() {
  const navigate = useNavigate()
  const location = useLocation()
  const recognitionPrefill = location.state as { catalogFood?: PostgresFoodItem; quantity?: number } | null
  const { settings } = useSettings()
  const timeZone = settings.applicationPreferences.timezone || 'UTC'
  const createMutation = useCreateHybridUnplannedMeal()
  const [values, setValues] = useState<QuickLogValues>(() => ({
    ...initialValues('UTC'),
    ...(recognitionPrefill?.quantity && recognitionPrefill.quantity > 0 ? { quantity: String(recognitionPrefill.quantity) } : {}),
  }))
  const [foodSearch, setFoodSearch] = useState(recognitionPrefill?.catalogFood?.name ?? '')
  const [debouncedFoodSearch, setDebouncedFoodSearch] = useState('')
  const [selectedFood, setSelectedFood] = useState<PostgresFoodItem | null>(recognitionPrefill?.catalogFood ?? null)
  const [errors, setErrors] = useState<QuickLogErrors>({})
  const [successMessage, setSuccessMessage] = useState('')
  const [successStatus, setSuccessStatus] = useState<'READY' | 'PENDING' | 'FAILED' | null>(null)
  const [formMessage, setFormMessage] = useState('')
  const [hasPendingAttempt, setHasPendingAttempt] = useState(false)
  const submittingRef = useRef(false)
  const interactedRef = useRef(false)
  const pendingAttemptRef = useRef<SubmissionAttempt | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const isSubmitting = createMutation.isPending
  const foodsQuery = useFoodCatalogSearch(debouncedFoodSearch.trim(), debouncedFoodSearch.trim().length >= 2 && !selectedFood)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFoodSearch(foodSearch), 250)
    return () => window.clearTimeout(timer)
  }, [foodSearch])

  useEffect(() => {
    if (!interactedRef.current) setValues((current) => ({
      ...current,
      date: getDateKeyInTimezone(new Date(), timeZone),
      time: getTimeKeyInTimezone(new Date(), timeZone),
    }))
  }, [timeZone])

  function update<K extends keyof QuickLogValues>(field: K, value: QuickLogValues[K]) {
    interactedRef.current = true
    pendingAttemptRef.current = null
    setHasPendingAttempt(false)
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setFormMessage('')
    setSuccessMessage('')
    setSuccessStatus(null)
  }

  function resetForm() {
    interactedRef.current = false
    setValues(initialValues(timeZone))
    setFoodSearch('')
    setDebouncedFoodSearch('')
    setSelectedFood(null)
    setErrors({})
    setFormMessage('')
    setSuccessMessage('')
    setSuccessStatus(null)
    setHasPendingAttempt(false)
    pendingAttemptRef.current = null
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current) return

    const nextErrors = validate(values, selectedFood, timeZone)
    setErrors(nextErrors)
    setFormMessage('')
    setSuccessMessage('')
    const firstError = Object.keys(nextErrors)[0] as QuickLogErrorField | undefined
    if (firstError) {
      setFormMessage('Please review the highlighted fields before saving.')
      const group = firstError === 'eatingCue' || firstError === 'hungerLevel'
      const target = group
        ? formRef.current?.querySelector<HTMLElement>(`[data-quick-log="${firstError}"]`)
        : firstError === 'foodId'
          ? formRef.current?.querySelector<HTMLElement>('[name="foodSearch"]')
          : formRef.current?.querySelector<HTMLElement>(`[name="${firstError}"]`)
      target?.focus()
      return
    }

    submittingRef.current = true
    try {
      const selectedCue = cueOptions.find((option) => option.value === values.eatingCue)
      if (!selectedFood || !selectedCue || !values.mealType || !values.hungerLevel) {
        throw new Error('The quick log details were incomplete.')
      }
      const input = {
        foodId: selectedFood.publicId,
        mealType: values.mealType,
        loggedAt: localDateTimeToIso(values.date, values.time, timeZone),
        quantity: Number(values.quantity),
        eatingCue: selectedCue.canonicalCue,
        ...(selectedCue.value !== 'OVERATE' ? { eatingCueDetail: selectedCue.value } : {}),
        hungerLevel: values.hungerLevel,
        ...(values.moodBefore ? { moodBefore: values.moodBefore } : {}),
        ...(values.moodAfter ? { moodAfter: values.moodAfter } : {}),
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
        ...(values.context.trim() ? { context: values.context.trim() } : {}),
      }
      const fingerprint = JSON.stringify(input)
      if (!pendingAttemptRef.current || pendingAttemptRef.current.fingerprint !== fingerprint) {
        pendingAttemptRef.current = { fingerprint, idempotencyKey: crypto.randomUUID() }
        setHasPendingAttempt(true)
      }
      const response = await createMutation.mutateAsync({ input, idempotencyKey: pendingAttemptRef.current.idempotencyKey })
      const syncStatus = response.syncStatus
      setSuccessStatus(syncStatus)
      setSuccessMessage(syncStatus === 'READY'
        ? `${selectedFood.name} was saved.`
        : syncStatus === 'FAILED'
          ? `${selectedFood.name} was saved, though some extra notes need a quick retry.`
          : `${selectedFood.name} was saved; extra notes are finishing saving.`)
      pendingAttemptRef.current = null
      setHasPendingAttempt(false)
      interactedRef.current = false
      setValues(initialValues(timeZone))
      setFoodSearch('')
      setDebouncedFoodSearch('')
      setSelectedFood(null)
      setErrors({})
      setFormMessage('')
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'IDEMPOTENCY_KEY_REUSED') {
        pendingAttemptRef.current = null
        setHasPendingAttempt(false)
        setFormMessage('Your meal details changed since the last attempt. Please submit again to save the updated entry.')
      } else if (error instanceof ApiRequestError && error.code === 'FOOD_ITEM_NOT_FOUND') {
        pendingAttemptRef.current = null
        setHasPendingAttempt(false)
        setSelectedFood(null)
        setFoodSearch('')
        setFormMessage('That catalog item is no longer available to your account. Search again and choose an available food.')
      } else if (error instanceof ApiRequestError && error.code === 'FOOD_NUTRITION_UNVERIFIED') {
        setErrors((current) => ({ ...current, foodId: 'Quick Log requires nutrition values from a verified source. Choose a verified catalog food.' }))
        setFormMessage('This catalog entry is not eligible for Quick Log because its nutrition source is not verified. Search again for a verified food.')
      } else {
        setFormMessage(`${error instanceof Error ? error.message : 'Something went wrong. Please try again.'} Retrying will keep your meal safe from duplicates.`)
      }
    } finally {
      submittingRef.current = false
    }
  }

  const selectedCueLabel = cueOptions.find((option) => option.value === values.eatingCue)?.label
  const quantity = Number(values.quantity)
  const nutritionPreview = selectedFood && selectedFood.calories !== null && selectedFood.proteinG !== null && selectedFood.carbsG !== null && selectedFood.fatG !== null && selectedFood.fiberG !== null && Number.isFinite(quantity) && quantity > 0 ? {
    calories: selectedFood.calories * quantity,
    proteinG: selectedFood.proteinG * quantity,
    carbsG: selectedFood.carbsG * quantity,
    fatG: selectedFood.fatG * quantity,
    fiberG: selectedFood.fiberG * quantity,
  } : null

  return (
    <main className="min-w-0 space-y-7 sm:space-y-8">
      <header>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.17em] text-muted">A moment of awareness</p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Quick Log</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">
          Record an unplanned meal and understand what influenced your eating.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-panel">
          No judgment here. A few thoughtful details can help you notice patterns over time.
        </p>
        <Button type="button" variant="light" className="mt-4" onClick={() => navigate('/recognize')}><ScanSearch aria-hidden="true" className="size-4" />Recognize from a meal photo</Button>
      </header>

      {successMessage ? (
        <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-tile border border-line bg-accent-soft/70 p-4 text-sm text-ink">
          {successStatus === 'FAILED' ? <AlertCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0" /> : <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
          <div><p className="font-semibold">{successStatus === 'READY' ? 'Quick Log saved' : successStatus === 'FAILED' ? 'Meal saved · retry notes' : 'Meal saved'}</p><p className="mt-0.5">{successMessage}</p><button type="button" className="mt-2 font-semibold text-ink underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => navigate('/meals')}>View Meal Log</button></div>
        </div>
      ) : null}
      {formMessage ? (
        <p role="alert" className="rounded-tile border border-accent bg-accent-soft/60 p-4 text-sm text-ink">{formMessage}</p>
      ) : null}

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <form ref={formRef} noValidate onSubmit={handleSubmit} aria-busy={isSubmitting} className="min-w-0 space-y-5">
          <fieldset disabled={isSubmitting} className="contents">
          <Card className="p-5 sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-accent-soft text-ink"><Utensils aria-hidden="true" className="size-5" /></span>
              <div><h2 className="font-semibold text-ink">Food information</h2><p className="mt-1 text-sm text-muted">Choose an available catalog item. Its nutrition source status is shown before saving; missing values are never estimated.</p></div>
            </div>

            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <div className="relative min-w-0 sm:col-span-2">
              <Input name="foodSearch" label="Search food catalog" placeholder="Search foods by name" maxLength={180} value={foodSearch} onChange={(event) => {
                  const next = event.target.value
                  pendingAttemptRef.current = null
                  setHasPendingAttempt(false)
                  setFoodSearch(next)
                  if (selectedFood && next.trim().toLocaleLowerCase() !== selectedFood.name.toLocaleLowerCase()) setSelectedFood(null)
                  setErrors((current) => ({ ...current, foodId: undefined }))
                  setFormMessage('')
                  setSuccessMessage('')
                }} error={errors.foodId} variant="light" required className="min-w-0" />
                {selectedFood ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-tile border border-line bg-cream/70 p-3" aria-live="polite">
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">Selected: {selectedFood.name}</p><p className="mt-0.5 text-xs text-muted">{selectedFood.category} · {selectedFood.servingLabel} ({selectedFood.servingG} g) · {nutritionSourceLabel(selectedFood)}</p></div>
                    <button type="button" className="min-h-10 rounded-tile px-3 text-sm font-semibold text-ink underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => { pendingAttemptRef.current = null; setHasPendingAttempt(false); setSelectedFood(null); setFoodSearch(''); setDebouncedFoodSearch('') }}>Change food</button>
                  </div>
                ) : null}
                {selectedFood && selectedFood.nutritionSource.status !== 'VERIFIED_SOURCE' ? <p role="status" className="mt-2 rounded-tile border border-line bg-cream/70 p-3 text-sm text-ink">This catalog entry is not source-verified, so it cannot be used for Quick Log. Search for a verified catalog item or record it through the regular meal journal.</p> : null}
                {!selectedFood && debouncedFoodSearch.trim().length >= 2 && foodsQuery.isFetching ? <p className="mt-2 text-sm text-muted" role="status">Searching the available catalog…</p> : null}
                {!selectedFood && foodsQuery.error ? <p className="mt-2 text-sm text-panel" role="alert">{foodsQuery.error instanceof Error ? foodsQuery.error.message : 'Catalog search is unavailable.'}</p> : null}
                {!selectedFood && !foodsQuery.isFetching && debouncedFoodSearch.trim().length >= 2 && foodsQuery.data?.length === 0 ? <p className="mt-2 rounded-tile bg-cream/70 p-3 text-sm text-muted">No available catalog foods match that search. Quick Log requires a catalog item with recorded nutrition; values are never estimated.</p> : null}
                {!selectedFood && (foodsQuery.data?.length ?? 0) > 0 ? (
                  <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-tile border border-line bg-surface p-2" aria-label="Available food catalog results">
                    {foodsQuery.data?.map((food) => (
                      <li key={food.publicId}>
                        <button type="button" onClick={() => {
                          pendingAttemptRef.current = null
                          setHasPendingAttempt(false)
                          setSelectedFood(food)
                          setFoodSearch(food.name)
                          setDebouncedFoodSearch('')
                          setErrors((current) => ({ ...current, foodId: undefined }))
                        }} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-tile px-3 py-2 text-left hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                          <span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{food.name}</span><span className="block truncate text-xs text-muted">{food.category} · {food.servingLabel} · {food.nutritionSource.status.replaceAll('_', ' ').toLowerCase()}</span></span>
                          <span className="shrink-0 text-xs tabular-nums text-muted">{food.calories} kcal</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <label className="grid min-w-0 content-start gap-2 text-sm font-medium text-ink" htmlFor="quick-meal-category">
                <span>Meal category <span className="text-accent" aria-hidden="true">*</span></span>
                <select id="quick-meal-category" name="mealType" value={values.mealType} onChange={(event) => update('mealType', event.target.value as MealCategory | '')} aria-invalid={Boolean(errors.mealType)} aria-describedby={errors.mealType ? 'quick-meal-category-error' : undefined} className={`${controlClassName} ${errors.mealType ? 'border-accent' : ''}`}>
                  <option value="">Choose a category</option>
                  {mealCategories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
                </select>
                {errors.mealType ? <span id="quick-meal-category-error" role="alert" className="text-xs font-normal text-panel">{errors.mealType}</span> : null}
              </label>

              <Input name="date" label="Meal date" type="date" value={values.date} onChange={(event) => update('date', event.target.value)} error={errors.date} variant="light" required className="min-w-0" />
              <Input name="time" label="Meal time" type="time" value={values.time} onChange={(event) => update('time', event.target.value)} error={errors.time} variant="light" required className="min-w-0" />
              <div className="min-w-0">
                <Input name="quantity" label="Portion size (servings)" type="number" min="0.5" max="100000" step="0.5" value={values.quantity} onChange={(event) => update('quantity', event.target.value)} error={errors.quantity} variant="light" required className="min-w-0" disabled={!selectedFood} />
                <p className="mt-1.5 text-xs leading-5 text-muted">{selectedFood ? `Measured in ${selectedFood.servingLabel} units.` : 'Select a catalog food to choose portions.'}</p>
              </div>
            </div>

            <div className="mt-5 rounded-tile border border-line bg-screen p-4" aria-live="polite">
              <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold text-ink">Calculated nutrition</h3><span className="text-xs text-muted">Catalog per-serving values × quantity</span></div>
              {nutritionPreview ? <div className="mt-3 grid grid-cols-2 gap-2 min-[480px]:grid-cols-3 sm:grid-cols-5">{([
                ['Calories', nutritionPreview.calories, 'kcal'], ['Protein', nutritionPreview.proteinG, 'g'], ['Carbohydrates', nutritionPreview.carbsG, 'g'], ['Fat', nutritionPreview.fatG, 'g'], ['Fibre', nutritionPreview.fiberG, 'g'],
              ] as const).map(([label, value, unit]) => <div key={label} className="rounded-tile bg-surface p-2.5"><p className="text-[11px] text-muted">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums text-ink">{Number.isInteger(value) ? value : value.toFixed(1)} <span className="text-[10px] font-normal text-muted">{unit}</span></p></div>)}</div> : <p className="mt-2 text-sm text-muted">Choose a food and serving quantity to preview its recorded nutrition.</p>}
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <fieldset className="min-w-0" data-quick-log="eatingCue" tabIndex={-1} aria-invalid={Boolean(errors.eatingCue)} aria-describedby={errors.eatingCue ? 'quick-cue-error' : undefined}>
              <legend className="text-base font-semibold text-ink">What influenced your eating?</legend>
              <p className="mt-1 text-sm text-muted">Choose the cue that feels closest to this moment.</p>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {cueOptions.map(({ icon, label, value }) => (
                  <Chip key={value} selected={values.eatingCue === value} icon={icon} className="min-h-12 w-full justify-start rounded-tile px-3 text-left text-xs sm:text-sm" aria-label={label} onClick={() => update('eatingCue', value)}>
                    {label}
                  </Chip>
                ))}
              </div>
              <p className="mt-3 text-xs leading-5 text-muted">Your selected eating cue and context are saved with your meal history.</p>
              {errors.eatingCue ? <p id="quick-cue-error" role="alert" className="mt-2 text-sm text-panel">{errors.eatingCue}</p> : null}
            </fieldset>
          </Card>

          <Card className="p-5 sm:p-6">
            <fieldset className="min-w-0" data-quick-log="hungerLevel" tabIndex={-1} aria-invalid={Boolean(errors.hungerLevel)} aria-describedby={errors.hungerLevel ? 'quick-hunger-error' : undefined}>
              <legend className="text-base font-semibold text-ink">How hungry did you feel?</legend>
              <p className="mt-1 text-sm text-muted">Use your own sense of hunger; there is no right answer.</p>
              <div className="mt-4 grid grid-cols-5 gap-2">
                {hungerOptions.map(({ label, value }) => (
                  <button key={value} type="button" aria-pressed={values.hungerLevel === value} aria-label={`${value}: ${label}`} onClick={() => update('hungerLevel', value)} className={`flex min-h-[5.5rem] min-w-0 flex-col items-center justify-center gap-2 rounded-tile border px-1.5 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 ${values.hungerLevel === value ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-surface text-muted hover:bg-cream'}`}>
                    <span className={`grid size-7 place-items-center rounded-full text-xs font-bold ${values.hungerLevel === value ? 'bg-accent text-ink' : 'bg-cream text-ink'}`}>{value}</span>
                    <span className="text-[10px] font-medium leading-tight sm:text-xs">{label}</span>
                  </button>
                ))}
              </div>
              {errors.hungerLevel ? <p id="quick-hunger-error" role="alert" className="mt-2 text-sm text-panel">{errors.hungerLevel}</p> : null}
            </fieldset>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-cream text-panel"><Heart aria-hidden="true" className="size-5" /></span>
              <div><h2 className="font-semibold text-ink">A little more context</h2><p className="mt-1 text-sm text-muted">Optional details can help you reflect later.</p></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid content-start gap-2 text-sm font-medium text-ink" htmlFor="mood-before">Mood before eating <span className="font-normal text-muted">(optional)</span>
                <select id="mood-before" name="moodBefore" value={values.moodBefore} onChange={(event) => update('moodBefore', event.target.value)} className={controlClassName}>
                  <option value="">Choose a mood</option>{moods.map((mood) => <option key={mood} value={mood.toUpperCase()}>{mood}</option>)}
                </select>
              </label>
              <label className="grid content-start gap-2 text-sm font-medium text-ink" htmlFor="mood-after">Mood after eating <span className="font-normal text-muted">(optional)</span>
                <select id="mood-after" name="moodAfter" value={values.moodAfter} onChange={(event) => update('moodAfter', event.target.value)} className={controlClassName}>
                  <option value="">Choose a mood</option>{moods.map((mood) => <option key={mood} value={mood.toUpperCase()}>{mood}</option>)}
                </select>
              </label>
              <label className="grid gap-2 text-sm font-medium text-ink sm:col-span-2" htmlFor="quick-log-notes">Notes <span className="font-normal text-muted">(optional)</span>
              <textarea id="quick-log-notes" name="notes" rows={3} maxLength={2000} value={values.notes} onChange={(event) => update('notes', event.target.value)} placeholder="Anything you would like to remember?" className="w-full resize-y rounded-tile border border-line bg-surface px-3 py-3 text-sm font-normal text-ink outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent" />
              </label>
              <label className="grid gap-2 text-sm font-medium text-ink sm:col-span-2" htmlFor="quick-log-context">Additional context <span className="font-normal text-muted">(optional)</span>
              <textarea id="quick-log-context" name="context" rows={3} maxLength={1000} value={values.context} onChange={(event) => update('context', event.target.value)} placeholder="For example, where you were or what was happening" className="w-full resize-y rounded-tile border border-line bg-surface px-3 py-3 text-sm font-normal text-ink outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent" />
              </label>
            </div>
          </Card>

          <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="light" icon={ArrowLeft} disabled={isSubmitting} onClick={() => navigate('/meals')}>Cancel</Button>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button variant="sand" icon={RotateCcw} disabled={isSubmitting} onClick={resetForm}>Reset form</Button>
              <Button type="submit" variant="accent" icon={Zap} loading={isSubmitting} disabled={isSubmitting} className="min-h-12 px-6">{hasPendingAttempt ? 'Retry Quick Log · same request' : 'Save Quick Log'}</Button>
            </div>
          </div>
          </fieldset>
        </form>

        <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start" aria-label="Quick Log summary">
          <Card className="overflow-hidden p-0">
            <div className="bg-cream px-5 pb-2 pt-5">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="unplanned">Unplanned meal</Badge>
                <span className="text-xs text-muted">A private reflection</span>
              </div>
              <div className="mx-auto mt-3 grid h-32 w-40 place-items-center">
                <FoodArt variant="bowl" bowlVariant="rainbow" title="Illustrative meal bowl" className="size-full" />
              </div>
            </div>
            <div className="p-5">
              <h2 className="font-semibold text-ink">Your entry at a glance</h2>
              <p className="mt-1 text-sm text-muted">{selectedFood?.name || 'Choose a catalog food'}</p>
              <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="text-muted">Eating cue</span><span className="text-right font-medium text-ink">{selectedCueLabel ?? 'Choose a cue'}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-muted">Hunger level</span><span className="text-right font-medium text-ink">{values.hungerLevel ? `${values.hungerLevel} / 5` : 'Choose a level'}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-muted">Portion</span><span className="text-right font-medium text-ink">{selectedFood ? `${values.quantity || '0'} × ${selectedFood.servingLabel}` : 'Choose a food'}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-muted">Calories</span><span className="text-right font-medium text-ink">{nutritionPreview ? `${Number.isInteger(nutritionPreview.calories) ? nutritionPreview.calories : nutritionPreview.calories.toFixed(1)} kcal` : '—'}</span></div>
              </div>
            </div>
          </Card>
          <Card className="flex gap-3 border border-line bg-cream/70 p-4 shadow-none">
            <Sparkles aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-panel" />
            <p className="text-xs leading-5 text-muted">This entry will appear in your Meal History.</p>
          </Card>
          <p className="flex items-start gap-2 px-1 text-[11px] leading-5 text-muted"><span className="mt-1 size-1.5 shrink-0 rounded-full bg-accent" /><span>Patterns are associations, not causes. This experience is not medical advice.</span></p>
        </aside>
      </div>
    </main>
  )
}

export default QuickLog
