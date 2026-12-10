import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Sparkles, Trash2 } from 'lucide-react'
import { analyzeMealNutrition, updateSmartMeal, type SmartMealItemInput, type SmartMealRecord, type SmartNutrition } from '../../api/smartMeals'
import { localDateTimeToIso, getDateKeyInTimezone, getTimeKeyInTimezone } from '../../lib/date'
import { validateMealClockTime } from '../../lib/mealTimeRules'
import { coreNutrients, formatSmartNutrient, hasVerifiedCatalogNutrition, scaleVerifiedCatalogNutrition, summarizeSmartNutrition } from '../../lib/smartNutrition'
import type { PostgresFoodItem } from '../../api/postgres'
import type { MealCategory } from '../../types/meal'
import { Button, Card } from '../ui'

type Draft = {
  key: string
  source: 'CATALOG' | 'MANUAL'
  foodPublicId?: string
  food?: PostgresFoodItem
  catalogServingLabel?: string | null
  catalogServingG?: number | null
  name: string
  category: string
  quantity: string
  unit: string
  analysisId?: string | null
  nutrition?: Partial<SmartNutrition>
  nutritionStatus: SmartMealRecord['items'][number]['nutritionStatus']
  originalQuantity: number
  originalUnit: string
  originalNutrition?: Partial<SmartNutrition>
}

const categories: Array<{ value: MealCategory; label: string }> = [{ value: 'BREAKFAST', label: 'Breakfast' }, { value: 'LUNCH', label: 'Lunch' }, { value: 'DINNER', label: 'Dinner' }, { value: 'SNACK', label: 'Snack' }]
const cueMapping: Record<NonNullable<SmartMealRecord['eatingCueDetail']>, NonNullable<SmartMealRecord['eatingCue']>> = {
  PHYSICAL_HUNGER: 'HUNGRY', CRAVINGS: 'CRAVING', STRESS: 'JUST_BECAUSE', BOREDOM: 'JUST_BECAUSE',
  EMOTIONAL_EATING: 'JUST_BECAUSE', SOCIAL_OCCASION: 'JUST_BECAUSE', CONVENIENCE: 'JUST_BECAUSE', OTHER: 'JUST_BECAUSE',
}
const controlClass = 'min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent'
const newId = () => crypto.randomUUID()

function scaleSavedNutrition(nutrition: Partial<SmartNutrition> | undefined, fromQuantity: number, toQuantity: number): Partial<SmartNutrition> | undefined {
  if (!nutrition || fromQuantity <= 0 || !Number.isFinite(toQuantity) || toQuantity <= 0) return undefined
  const factor = toQuantity / fromQuantity
  return Object.fromEntries(Object.entries(nutrition).map(([key, value]) => [key, typeof value === 'number' && Number.isFinite(value) ? value * factor : null])) as Partial<SmartNutrition>
}

function previewDraftNutrition(draft: Draft): Partial<SmartNutrition> | undefined {
  const quantity = Number(draft.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0) return undefined
  if (draft.food && hasVerifiedCatalogNutrition(draft.food)) {
    return scaleVerifiedCatalogNutrition(draft.food, quantity, draft.unit)
  }
  if (draft.nutritionStatus === 'VERIFIED_SOURCE' && draft.originalNutrition) {
    if (draft.unit.trim().toLocaleLowerCase('en-US') === draft.originalUnit.trim().toLocaleLowerCase('en-US')) {
      return scaleSavedNutrition(draft.originalNutrition, draft.originalQuantity, quantity)
    }
    if (draft.unit.trim().toLocaleLowerCase('en-US') === 'g' && draft.catalogServingG && draft.catalogServingG > 0 && draft.originalUnit.trim().toLocaleLowerCase('en-US') === (draft.catalogServingLabel ?? '').trim().toLocaleLowerCase('en-US')) {
      return scaleSavedNutrition(draft.originalNutrition, draft.originalQuantity * draft.catalogServingG, quantity)
    }
  }
  return draft.nutrition
}

export function SmartMealEditDialog({ meal, timeZone, onClose }: { meal: SmartMealRecord; timeZone: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [mealType, setMealType] = useState<MealCategory>(meal.mealType)
  const [logType, setLogType] = useState<'REGULAR' | 'UNPLANNED'>(meal.logType)
  const [date, setDate] = useState(() => getDateKeyInTimezone(new Date(meal.loggedAt), timeZone))
  const [time, setTime] = useState(() => getTimeKeyInTimezone(new Date(meal.loggedAt), timeZone))
  const [notes, setNotes] = useState(meal.notes ?? '')
  const [cue, setCue] = useState<NonNullable<SmartMealRecord['eatingCue']>>(meal.eatingCue ?? 'HUNGRY')
  const [cueDetail, setCueDetail] = useState<NonNullable<SmartMealRecord['eatingCueDetail']> | ''>(meal.eatingCueDetail ?? '')
  const [context, setContext] = useState(meal.context ?? '')
  const [hungerLevel, setHungerLevel] = useState(meal.hungerLevel == null ? '' : String(meal.hungerLevel))
  const [moodBefore, setMoodBefore] = useState(meal.moodBefore ?? '')
  const [moodAfter, setMoodAfter] = useState(meal.moodAfter ?? '')
  const [drafts, setDrafts] = useState<Draft[]>(() => meal.items.map((item) => ({
    key: item.mealPublicId,
    source: item.source,
    foodPublicId: item.foodPublicId.replace(/^food_/, ''),
    catalogServingLabel: item.catalogServingLabel ?? null,
    catalogServingG: item.catalogServingG ?? null,
    name: item.foodName,
    category: item.category || 'Other',
    quantity: String(item.quantity),
    unit: item.servingUnit,
    analysisId: item.analysisId,
    nutrition: item.nutrition,
    nutritionStatus: item.nutritionStatus,
    originalQuantity: item.quantity,
    originalUnit: item.servingUnit,
    originalNutrition: item.nutrition,
  })))
  const [manualName, setManualName] = useState('')
  const [manualQuantity, setManualQuantity] = useState('1')
  const [manualUnit, setManualUnit] = useState('serving')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [busyItem, setBusyItem] = useState<string | null>(null)
  const [mutationAttempt, setMutationAttempt] = useState<{ key: string; fingerprint: string } | null>(null)

  const changedEstimateCount = useMemo(() => drafts.filter((draft) => !draft.analysisId && meal.items.some((item) => item.mealPublicId === draft.key && item.nutritionStatus === 'LLM_ESTIMATED')).length, [drafts, meal.items])
  const { totals } = useMemo(() => summarizeSmartNutrition(drafts.map(previewDraftNutrition)), [drafts])

  function updateDraft(key: string, changes: Partial<Draft>) {
    setDrafts((current) => current.map((draft) => {
      if (draft.key !== key) return draft
      const next = { ...draft, ...changes }
      if ((changes.quantity !== undefined || changes.unit !== undefined || changes.name !== undefined || changes.source !== undefined) && next.nutritionStatus !== 'VERIFIED_SOURCE') {
        next.analysisId = null
        next.nutrition = undefined
        next.nutritionStatus = 'UNKNOWN'
      }
      return next
    }))
  }

  function addManual() {
    if (!manualName.trim() || !Number.isFinite(Number(manualQuantity)) || Number(manualQuantity) <= 0 || !manualUnit.trim()) { setError('Enter a food name, positive quantity and serving unit.'); return }
    setDrafts((current) => [...current, {
      key: newId(),
      source: 'MANUAL',
      name: manualName.trim(),
      category: 'Other',
      quantity: manualQuantity,
      unit: manualUnit.trim(),
      nutritionStatus: 'UNKNOWN',
      originalQuantity: Number(manualQuantity),
      originalUnit: manualUnit.trim(),
    }])
    setManualName(''); setManualQuantity('1'); setManualUnit('serving'); setError('')
  }

  async function estimate(draft: Draft) {
    const quantity = Number(draft.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) { setError(`Enter a valid serving quantity for ${draft.name}.`); return }
    setBusyItem(draft.key); setError(''); setSuccess('')
    try {
      const result = await analyzeMealNutrition({ foodName: draft.name, serving: { quantity, unit: draft.unit } }, newId())
      setDrafts((current) => current.map((item) => item.key === draft.key ? {
        ...item,
        analysisId: result.analysisId,
        nutrition: result.nutrition,
        nutritionStatus: 'LLM_ESTIMATED',
      } : item))
      setSuccess('Nutrition was recalculated and remains labeled as an estimate.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Nutrition analysis failed. You can keep the item with nutrition unavailable.') }
    finally { setBusyItem(null) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRef.current) return
    if (!drafts.length) { setError('A saved meal must contain at least one food item.'); return }
    const timeValidationError = validateMealClockTime(mealType, time)
    if (timeValidationError) { setError(timeValidationError); return }
    savingRef.current = true
    try {
      const loggedAt = localDateTimeToIso(date, time, timeZone)
      const items: SmartMealItemInput[] = drafts.map((draft) => {
        const quantity = Number(draft.quantity)
        if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(`Enter a positive serving quantity for ${draft.name}.`)
        return draft.source === 'CATALOG' && draft.foodPublicId
          ? { source: 'CATALOG', foodPublicId: `food_${draft.foodPublicId}`, quantity, servingUnit: draft.unit, ...(draft.analysisId ? { analysisId: draft.analysisId } : {}) }
          : { source: 'MANUAL', foodName: draft.name.trim(), category: draft.category, quantity, servingUnit: draft.unit, ...(draft.analysisId ? { analysisId: draft.analysisId } : {}) }
      })
      const payload = { mealType, logType, loggedAt, timezone: timeZone, notes: notes.trim() || undefined, items, ...(logType === 'UNPLANNED' ? {
        eatingCue: cue,
        ...(cueDetail ? { eatingCueDetail: cueDetail } : {}),
        ...(context.trim() ? { context: context.trim() } : {}),
        ...(hungerLevel ? { hungerLevel: Number(hungerLevel) } : {}),
        ...(moodBefore.trim() ? { moodBefore: moodBefore.trim() } : {}),
        ...(moodAfter.trim() ? { moodAfter: moodAfter.trim() } : {}),
      } : {}) }
      const fingerprint = JSON.stringify({ expectedRevision: meal.revision, ...payload })
      const key = mutationAttempt?.fingerprint === fingerprint ? mutationAttempt.key : newId()
      setMutationAttempt({ key, fingerprint }); setSaving(true); setError(''); setSuccess('')
      await updateSmartMeal(meal.publicId, { expectedRevision: meal.revision, ...payload }, key)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-groups'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-sync-failures'] }),
        queryClient.invalidateQueries({ queryKey: ['meals'] }),
        queryClient.invalidateQueries({ queryKey: ['postgres-meals'] }),
        queryClient.invalidateQueries({ queryKey: ['postgres-health'] }),
      ])
      setSuccess('Meal changes saved.')
      window.setTimeout(onClose, 250)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The meal could not be updated. Retry the same changes safely.') }
    finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/45 p-3 sm:p-6" role="presentation" onKeyDown={(event) => { if (event.key === 'Escape' && !saving) onClose() }}>
    <section role="dialog" aria-modal="true" aria-labelledby="smart-meal-edit-title" className="my-auto max-h-[95vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-surface p-4 shadow-card sm:p-6">
      <header className="flex items-start justify-between gap-3"><div><h2 id="smart-meal-edit-title" className="text-xl font-semibold text-ink">Edit meal</h2><p className="mt-1 text-sm text-muted">Update meal details, food items, or serving sizes.</p></div><Button type="button" variant="light" disabled={saving} onClick={onClose}>Close</Button></header>
      <form className="mt-5 space-y-5" onSubmit={(event) => void save(event)}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-xs font-medium text-ink">Meal type<select className={controlClass} value={mealType} onChange={(event) => setMealType(event.target.value as MealCategory)}>{categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Entry type<select className={controlClass} value={logType} onChange={(event) => setLogType(event.target.value as 'REGULAR' | 'UNPLANNED')}><option value="REGULAR">Regular</option><option value="UNPLANNED">Unplanned</option></select></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Date<input required type="date" className={controlClass} value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Time<input required type="time" className={controlClass} value={time} onChange={(event) => setTime(event.target.value)} /></label>
        </div>
        {validateMealClockTime(mealType, time) ? (
          <p role="alert" className="rounded-xl border border-accent bg-accent-soft/70 p-3 text-xs text-ink">
            {validateMealClockTime(mealType, time)}
          </p>
        ) : null}
        {logType === 'UNPLANNED' ? <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium text-ink">Eating cue<select className={controlClass} value={cue} onChange={(event) => { const next = event.target.value as NonNullable<SmartMealRecord['eatingCue']>; setCue(next); if (cueDetail && cueMapping[cueDetail] !== next) setCueDetail('') }}><option value="HUNGRY">Physical hunger</option><option value="CRAVING">Cravings</option><option value="OVERATE">Ate more than intended</option><option value="JUST_BECAUSE">Other context</option></select></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Detailed cue<select className={controlClass} value={cueDetail} onChange={(event) => setCueDetail(event.target.value as NonNullable<SmartMealRecord['eatingCueDetail']> | '')}><option value="">Not recorded</option>{Object.entries(cueMapping).filter(([, parent]) => parent === cue).map(([value]) => <option key={value} value={value}>{value.replaceAll('_', ' ').toLowerCase()}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Hunger level (1–5)<select className={controlClass} value={hungerLevel} onChange={(event) => setHungerLevel(event.target.value)}><option value="">Not recorded</option>{[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Context<input className={controlClass} maxLength={1000} value={context} onChange={(event) => setContext(event.target.value)} /></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Mood before eating<input className={controlClass} maxLength={80} value={moodBefore} onChange={(event) => setMoodBefore(event.target.value)} /></label>
          <label className="grid gap-1 text-xs font-medium text-ink">Mood after eating<input className={controlClass} maxLength={80} value={moodAfter} onChange={(event) => setMoodAfter(event.target.value)} /></label>
        </div> : null}
        <label className="grid gap-1 text-xs font-medium text-ink">Meal notes<textarea className="min-h-16 rounded-xl border border-line bg-surface p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>

        <section className="space-y-3"><h3 className="text-sm font-semibold text-ink">Food items</h3>{drafts.map((draft) => {
          const saved = meal.items.find((item) => item.mealPublicId === draft.key)
          const estimateInvalidated = saved?.nutritionStatus === 'LLM_ESTIMATED' && !draft.analysisId
          const itemPreview = previewDraftNutrition(draft)
          const verifiedCatalog = draft.nutritionStatus === 'VERIFIED_SOURCE'
          const unitOptions = verifiedCatalog && draft.catalogServingLabel
            ? [draft.catalogServingLabel, ...(draft.catalogServingG && draft.catalogServingG > 0 && draft.catalogServingLabel !== 'g' ? ['g'] : [])]
            : null
          return <Card key={draft.key} className="space-y-3 border border-line p-3 shadow-none"><div className="grid gap-2 sm:grid-cols-[1fr_7rem_8rem_auto] sm:items-end">
            {draft.source === 'MANUAL' ? <label className="grid gap-1 text-xs font-medium text-ink">Food name<input required className={controlClass} value={draft.name} onChange={(event) => updateDraft(draft.key, { name: event.target.value })} /></label> : <div className="min-w-0"><p className="text-[11px] text-muted">Catalog food · {draft.nutritionStatus.replaceAll('_', ' ')}</p><p className="mt-1 truncate text-sm font-medium text-ink">{draft.name}</p><Button type="button" variant="light" className="mt-1 min-h-8 px-2 text-[11px]" onClick={() => updateDraft(draft.key, { source: 'MANUAL', foodPublicId: undefined, food: undefined, analysisId: null })}>Change to manual name</Button></div>}
            <label className="grid gap-1 text-xs font-medium text-ink">Quantity<input required min="0.001" step="any" type="number" className={controlClass} value={draft.quantity} onChange={(event) => updateDraft(draft.key, { quantity: event.target.value })} /></label>
            <label className="grid gap-1 text-xs font-medium text-ink">Unit{unitOptions ? <select className={controlClass} value={draft.unit} onChange={(event) => updateDraft(draft.key, { unit: event.target.value })}>{unitOptions.map((u) => <option key={u} value={u}>{u}</option>)}</select> : <input required maxLength={60} className={controlClass} value={draft.unit} onChange={(event) => updateDraft(draft.key, { unit: event.target.value })} />}</label>
            <Button type="button" variant="light" icon={Trash2} aria-label={`Remove ${draft.name}`} onClick={() => setDrafts((current) => current.filter((item) => item.key !== draft.key))}>Remove</Button>
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-cream/50 p-2 text-xs sm:grid-cols-4">
            {coreNutrients.map(([key, label, unit]) => (
              <div key={key}>
                <span className="block text-[10px] uppercase tracking-wide text-muted">{label}</span>
                <span className="font-semibold tabular-nums text-ink">{formatSmartNutrient(itemPreview?.[key])}{itemPreview?.[key] == null ? '' : ` ${unit}`}</span>
              </div>
            ))}
          </div>
          {estimateInvalidated ? <p className="text-xs text-accent">Serving or food changed; the prior estimate was cleared. Recalculate or save with nutrition unavailable.</p> : null}
          {!verifiedCatalog ? <Button type="button" variant="sand" icon={Sparkles} loading={busyItem === draft.key} disabled={busyItem === draft.key} onClick={() => void estimate(draft)}>{draft.analysisId ? 'Recalculate nutrition' : 'Estimate nutrition'}</Button> : null}
          {saved?.nutritionStatus === 'LLM_ESTIMATED' && !estimateInvalidated ? <p className="text-xs text-muted">Existing estimate preserved for the unchanged confirmed serving.</p> : null}
          </Card>
        })}</section>

        <Card className="space-y-2 border border-line bg-cream/60 p-3 shadow-none">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Recalculated meal totals</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {coreNutrients.map(([key, label, unit]) => (
              <div key={key} className="rounded-lg bg-surface p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted">{label}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{formatSmartNutrient(totals[key])}{totals[key] == null ? '' : ` ${unit}`}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted">Totals are calculated only when every item has that nutrient available.</p>
        </Card>

        <Card className="space-y-2 p-3 shadow-none"><h3 className="text-sm font-semibold text-ink">Add food item</h3><div className="grid gap-2 sm:grid-cols-[1fr_7rem_8rem_auto] sm:items-end"><label className="grid gap-1 text-xs font-medium text-ink">Food name<input className={controlClass} value={manualName} onChange={(event) => setManualName(event.target.value)} /></label><label className="grid gap-1 text-xs font-medium text-ink">Quantity<input className={controlClass} type="number" min="0.001" step="any" value={manualQuantity} onChange={(event) => setManualQuantity(event.target.value)} /></label><label className="grid gap-1 text-xs font-medium text-ink">Unit<input className={controlClass} value={manualUnit} onChange={(event) => setManualUnit(event.target.value)} /></label><Button type="button" variant="light" icon={Plus} onClick={addManual}>Add item</Button></div></Card>
        {changedEstimateCount > 0 ? <p className="rounded-lg bg-cream p-3 text-xs text-ink">{changedEstimateCount} previous estimate{changedEstimateCount === 1 ? '' : 's'} will be unavailable until recalculated.</p> : null}
        {success ? <p role="status" className="rounded-lg bg-cream p-3 text-sm text-ink">{success}</p> : null}{error ? <p role="alert" className="rounded-lg border border-accent bg-accent-soft p-3 text-sm text-ink">{error}</p> : null}
        <footer className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><Button type="button" variant="light" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" variant="dark" disabled={saving || !drafts.length} loading={saving}>Save changes</Button></footer>
      </form>
    </section>
  </div>
}
