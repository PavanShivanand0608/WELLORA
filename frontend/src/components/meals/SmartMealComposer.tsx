import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Camera, Check, CircleAlert, ImagePlus, Plus, RotateCcw, Sparkles, Trash2, Utensils, X } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ApiRequestError } from '../../api/client'
import { analyzeMealNutrition, saveSmartMeal, type NutritionAnalysisResult, type SmartMealItemInput, type SmartMealWriteInput, type SmartNutrition } from '../../api/smartMeals'
import { useFoodRecognition } from '../../hooks/useFoodRecognition'
import { useSettings } from '../../context/SettingsContext'
import { localDateTimeToIso, getTimeKeyInTimezone } from '../../lib/date'
import { MEAL_TIME_RULES, validateMealClockTime } from '../../lib/mealTimeRules'
import {
  LOW_CONFIDENCE_THRESHOLD,
  normalizeFoodTokenText,
  selectRecognizedCandidates,
  type NormalizedCandidate,
  type RecognitionDraftMeta,
} from '../../lib/recognitionDrafts'
import { coreNutrients, detailNutrients, fatSugarDetails, formatSmartNutrient, mineralDetails, summarizeSmartNutrition, vitaminDetails } from '../../lib/smartNutrition'
import type { MealCategory } from '../../types/meal'
import { Badge, Button, Card } from '../ui'

type Mode = 'image' | 'manual'
type LogType = 'REGULAR' | 'UNPLANNED'
type CueValue = 'HUNGRY' | 'CRAVING' | 'OVERATE' | 'JUST_BECAUSE'
type CueDetailValue = NonNullable<SmartMealWriteInput['eatingCueDetail']>

interface DraftFood {
  key: string
  source: 'MANUAL'
  name: string
  category: string
  quantity: string
  servingUnit: string
  preparationMethod: string
  ingredientsText: string
  analysis?: NutritionAnalysisResult
  analysisKey: string
  recognition?: RecognitionDraftMeta
}

const categories: Array<{ value: MealCategory; label: string }> = [
  { value: 'BREAKFAST', label: 'Breakfast' }, { value: 'LUNCH', label: 'Lunch' },
  { value: 'DINNER', label: 'Dinner' }, { value: 'SNACK', label: 'Snack' },
]
const cues: ReadonlyArray<{ value: CueValue; label: string }> = [
  { value: 'HUNGRY', label: 'Physical hunger' }, { value: 'CRAVING', label: 'Cravings' },
  { value: 'OVERATE', label: 'Ate more than intended' }, { value: 'JUST_BECAUSE', label: 'Other context' },
]
const cueDetailOptions: ReadonlyArray<{ value: CueDetailValue; parent: CueValue; label: string }> = [
  { value: 'PHYSICAL_HUNGER', parent: 'HUNGRY', label: 'Physical hunger' },
  { value: 'CRAVINGS', parent: 'CRAVING', label: 'Cravings' },
  { value: 'STRESS', parent: 'JUST_BECAUSE', label: 'Stress' },
  { value: 'BOREDOM', parent: 'JUST_BECAUSE', label: 'Boredom' },
  { value: 'EMOTIONAL_EATING', parent: 'JUST_BECAUSE', label: 'Emotional eating' },
  { value: 'SOCIAL_OCCASION', parent: 'JUST_BECAUSE', label: 'Social occasion' },
  { value: 'CONVENIENCE', parent: 'JUST_BECAUSE', label: 'Convenience' },
  { value: 'OTHER', parent: 'JUST_BECAUSE', label: 'Other' },
]
const moods = ['Calm', 'Content', 'Happy', 'Neutral', 'Stressed', 'Low', 'Tired', 'Other']
const units = ['g', 'ml', 'piece', 'cup', 'tbsp', 'tsp', 'slice', 'bowl', 'plate', 'serving']
const blankDraft = () => ({ name: '', category: 'Other', unit: 'serving' })
const id = () => crypto.randomUUID()

function itemNutrition(item: DraftFood): SmartNutrition | undefined {
  return item.analysis?.nutrition
}

function nutritionSourceText(item: DraftFood) {
  if (item.analysis?.status === 'ESTIMATED') return 'Estimated nutrition — review before saving.'
  if (item.recognition) return 'Confirm the food name and serving to estimate or review nutrition.'
  return 'Nutrition not estimated yet.'
}

function buildDraftFromCandidate(candidate: NormalizedCandidate): DraftFood {
  return {
    key: id(),
    source: 'MANUAL',
    name: candidate.displayName,
    category: 'Other',
    quantity: '1',
    servingUnit: 'serving',
    preparationMethod: '',
    ingredientsText: '',
    analysisKey: id(),
    recognition: {
      confidencePercent: candidate.confidence_percent,
      lowConfidence: candidate.confidence_percent < LOW_CONFIDENCE_THRESHOLD,
    },
  }
}

export function SmartMealComposer({ selectedDate, onDateChange, onSaved }: { selectedDate: string; onDateChange: (dateKey: string) => void; onSaved?: (dateKey: string) => void }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const plannedMealAppliedRef = useRef(false)
  const { settings } = useSettings()
  const timeZone = settings.applicationPreferences.timezone || 'UTC'
  const queryClient = useQueryClient()
  const recognition = useFoodRecognition()
  const [start] = useState(() => new Date())
  const urlModeParam = searchParams.get('mode')
  const mode: Mode = urlModeParam === 'manual' ? 'manual' : 'image'
  const [logTypeOverride, setLogTypeOverride] = useState<{ param: string | null; value: LogType } | null>(null)
  const logType: LogType = logTypeOverride && logTypeOverride.param === urlModeParam
    ? logTypeOverride.value
    : urlModeParam === 'unplanned'
      ? 'UNPLANNED'
      : 'REGULAR'
  const setLogType = (value: LogType) => setLogTypeOverride({ param: urlModeParam, value })
  const [mealType, setMealType] = useState<MealCategory>('LUNCH')
  const [mealTime, setMealTime] = useState(getTimeKeyInTimezone(start, timeZone))
  const [notes, setNotes] = useState('')
  const [eatingCue, setEatingCue] = useState<CueValue>('HUNGRY')
  const [eatingCueDetail, setEatingCueDetail] = useState<CueDetailValue | ''>('PHYSICAL_HUNGER')
  const [hungerLevel, setHungerLevel] = useState<string>('')
  const [moodBefore, setMoodBefore] = useState('')
  const [moodAfter, setMoodAfter] = useState('')
  const [contextText, setContextText] = useState('')
  const [drafts, setDrafts] = useState<DraftFood[]>([])
  const draftsRef = useRef<DraftFood[]>([])
  useEffect(() => { draftsRef.current = drafts }, [drafts])
  const [manual, setManual] = useState(blankDraft)
  const [photo, setPhoto] = useState<File | null>(null)
  const [imageConsent, setImageConsent] = useState(false)
  const [review, setReview] = useState(false)
  const [busyAnalysis, setBusyAnalysis] = useState<string | null>(null)
  const [estimatingKeys, setEstimatingKeys] = useState<Record<string, boolean>>({})
  const [waitingKeys, setWaitingKeys] = useState<Record<string, boolean>>({})
  const inFlightKeysRef = useRef<Set<string>>(new Set())
  const [estimatingAll, setEstimatingAll] = useState(false)
  const mealTimeError = useMemo(() => validateMealClockTime(mealType, mealTime), [mealType, mealTime])
  const [analysisErrors, setAnalysisErrors] = useState<Record<string, { kind: 'FAILED' | 'UNKNOWN'; message: string }>>({})
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    if (plannedMealAppliedRef.current) return
    const plannedMeal = (location.state as {
      plannedMeal?: {
        title: string
        mealType: MealCategory
        date?: string
        time?: string
        quantity?: number
        servingUnit?: string
        ingredients?: string[]
        notes?: string
      }
    } | null)?.plannedMeal
    if (!plannedMeal) return
    plannedMealAppliedRef.current = true
    setMealType(plannedMeal.mealType)
    if (plannedMeal.time) setMealTime(plannedMeal.time)
    if (plannedMeal.date) onDateChange(plannedMeal.date)
    if (plannedMeal.notes) setNotes(plannedMeal.notes)
    const unit = plannedMeal.servingUnit && units.includes(plannedMeal.servingUnit) ? plannedMeal.servingUnit : 'serving'
    setDrafts([{
      key: id(),
      source: 'MANUAL',
      name: plannedMeal.title,
      category: 'Planned',
      quantity: String(plannedMeal.quantity ?? 1),
      servingUnit: unit,
      preparationMethod: '',
      ingredientsText: plannedMeal.ingredients?.join(', ') ?? '',
      analysisKey: id(),
    }])
    setSuccess(`Loaded "${plannedMeal.title}" from your meal plan. Estimate nutrition and confirm before saving.`)
  }, [location.state, onDateChange])
  const [saveAttempt, setSaveAttempt] = useState<{ fingerprint: string; key: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const previewUrl = useMemo(() => photo ? URL.createObjectURL(photo) : '', [photo])
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  function updateMode(next: Mode) {
    setSearchParams((current) => { const nextParams = new URLSearchParams(current); nextParams.set('mode', next); return nextParams }, { replace: true })
    setError('')
  }

  function prefillManualFood(name: string) {
    setManual((current) => ({ ...current, name: name.trim() }))
    updateMode('manual')
    setSuccess('Confirm the food name and serving unit below, then add it to your meal.')
  }

  function addManualFood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!manual.name.trim()) { setError('Enter a food name before adding it.'); return }
    const addition: DraftFood = { key: id(), source: 'MANUAL', name: manual.name.trim(), category: manual.category.trim() || 'Other', quantity: '1', servingUnit: manual.unit, preparationMethod: '', ingredientsText: '', analysisKey: id() }
    setDrafts((current) => [...current, addition])
    setManual(blankDraft())
    setError('')
    setSaveAttempt(null)
  }

  function updateDraft(key: string, patch: Partial<DraftFood>) {
    setDrafts((current) => current.map((item) => item.key === key ? { ...item, ...patch, analysis: undefined, analysisKey: id() } : item))
    setSaveAttempt(null)
    setAnalysisErrors((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function removeDraft(key: string) {
    setDrafts((current) => current.filter((item) => item.key !== key))
    setSaveAttempt(null)
    setAnalysisErrors((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  async function addRecognizedCandidates(candidates: NormalizedCandidate[], skippedDuplicates = 0) {
    if (candidates.length === 0) {
      if (skippedDuplicates > 0) {
        setSuccess(`All recognized candidates are already in your meal (${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'} skipped).`)
      } else {
        setError('No food candidates were returned. Enter the food manually.')
      }
      return
    }
    const existingKeys = new Set(draftsRef.current.map((item) => normalizeFoodTokenText(item.name)))
    const uniqueAdditions: DraftFood[] = []
    for (const candidate of candidates) {
      if (existingKeys.has(candidate.normalizedKey)) continue
      existingKeys.add(candidate.normalizedKey)
      uniqueAdditions.push(buildDraftFromCandidate(candidate))
    }
    if (uniqueAdditions.length === 0) {
      setSuccess(`Recognized items are already in your meal.`)
      return
    }
    setDrafts((current) => [...current, ...uniqueAdditions])
    setSaveAttempt(null)

    const lowConfidenceCount = uniqueAdditions.filter((item) => item.recognition?.lowConfidence).length
    const parts = [
      `Added ${uniqueAdditions.length} recognized food${uniqueAdditions.length === 1 ? '' : 's'} to your meal`,
      skippedDuplicates > 0 ? `${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'} skipped` : null,
      lowConfidenceCount > 0 ? 'low-confidence prediction(s) flagged for review' : null,
    ].filter(Boolean)
    setSuccess(`${parts.join(' · ')}. Estimating nutrition…`)
    await runBatchEstimation(uniqueAdditions)
  }

  async function runRecognition(targetFile: File) {
    if (!['image/jpeg', 'image/png'].includes(targetFile.type) || targetFile.size === 0 || targetFile.size > 10 * 1024 * 1024) {
      setError('Choose a non-empty JPEG or PNG image smaller than 10 MB.')
      return
    }
    setError('')
    setSuccess('')
    try {
      const result = await recognition.mutateAsync(targetFile)
      const { selected, skippedDuplicates } = selectRecognizedCandidates(result.topPredictions, draftsRef.current.map((item) => item.name))
      await addRecognizedCandidates(selected, skippedDuplicates)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Image recognition is temporarily unavailable. Any items already in your meal were preserved.')
    }
  }

  async function recognizeImage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!photo) { setError('Choose a JPEG or PNG image first.'); return }
    if (!imageConsent) { setError('Confirm that you want to send this image to the configured food classifier.'); return }
    await runRecognition(photo)
  }

  function handleImageSelected(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null
    setPhoto(nextFile)
    setSuccess('')
    setError('')
    if (!nextFile) return
    if (!['image/jpeg', 'image/png'].includes(nextFile.type) || nextFile.size === 0 || nextFile.size > 10 * 1024 * 1024) {
      setError('Choose a non-empty JPEG or PNG image smaller than 10 MB.')
      return
    }
    if (imageConsent) {
      void runRecognition(nextFile)
    }
  }

  async function analyzeDraft(
    item: DraftFood,
    options: { forceNewKey?: boolean; preserveTopError?: boolean } = {},
  ): Promise<{ ok: boolean; stopBatch?: boolean; message?: string }> {
    const quantity = Number(item.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) {
      const msg = `Enter a valid positive serving quantity for ${item.name}.`
      if (!options.preserveTopError) setError(msg)
      return { ok: false, message: msg }
    }

    if (inFlightKeysRef.current.has(item.key)) {
      return { ok: false, message: `Nutrition estimation is already running for ${item.name}.` }
    }

    const priorError = analysisErrors[item.key]
    // Confirmed failures (non-timeout) must rotate the idempotency key so
    // retries actually execute against OpenRouter instead of replaying FAILED.
    const shouldRotateKey = Boolean(options.forceNewKey || priorError?.kind === 'FAILED')
    const activeKey = shouldRotateKey ? id() : item.analysisKey
    if (shouldRotateKey) {
      setDrafts((current) => current.map((draft) => draft.key === item.key ? { ...draft, analysisKey: activeKey } : draft))
    }

    if (!options.preserveTopError) setError('')
    setAnalysisErrors((current) => {
      if (!(item.key in current)) return current
      const next = { ...current }
      delete next[item.key]
      return next
    })
    inFlightKeysRef.current.add(item.key)
    setWaitingKeys((current) => {
      if (!(item.key in current)) return current
      const next = { ...current }
      delete next[item.key]
      return next
    })
    setEstimatingKeys((current) => ({ ...current, [item.key]: true }))
    setBusyAnalysis(item.key)
    try {
      const result = await analyzeMealNutrition({
        foodName: item.name,
        serving: { quantity, unit: item.servingUnit },
        ...(item.preparationMethod.trim() ? { preparationMethod: item.preparationMethod.trim() } : {}),
        ...(item.ingredientsText.trim() ? { ingredients: item.ingredientsText.split(',').map((ingredient) => ingredient.trim()).filter(Boolean) } : {}),
      }, activeKey)
      setDrafts((current) => current.map((draft) => draft.key === item.key ? { ...draft, analysisKey: activeKey, analysis: result } : draft))
      return { ok: true }
    } catch (cause) {
      const code = cause instanceof ApiRequestError
        ? (cause.code ?? '')
        : (cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : '')
      const status = cause instanceof ApiRequestError ? cause.status : undefined
      const message = cause instanceof Error ? cause.message : 'Nutrition estimation failed. You can retry or keep nutrition unavailable.'
      const isUnknown = code === 'NUTRITION_PROVIDER_TIMEOUT' || code === 'NUTRITION_ANALYSIS_OUTCOME_UNKNOWN'
      setAnalysisErrors((current) => ({
        ...current,
        [item.key]: { kind: isUnknown ? 'UNKNOWN' : 'FAILED', message },
      }))
      if (!options.preserveTopError) setError(message)
      const stopBatch = [
        'NUTRITION_ESTIMATION_NOT_CONFIGURED',
        'SMART_MEAL_MIGRATION_REQUIRED',
        'NUTRITION_PROVIDER_AUTH',
        'NUTRITION_PROVIDER_BILLING',
      ].includes(code)
      return { ok: false, stopBatch, message: status === 429 ? 'Nutrition estimation is busy right now. Click Retry estimate to try again.' : message }
    } finally {
      inFlightKeysRef.current.delete(item.key)
      setEstimatingKeys((current) => {
        if (!(item.key in current)) return current
        const next = { ...current }
        delete next[item.key]
        return next
      })
      setBusyAnalysis((current) => (current === item.key ? null : current))
    }
  }

  async function runBatchEstimation(targets: DraftFood[]) {
    const eligible = targets.filter((item) => !inFlightKeysRef.current.has(item.key))
    if (eligible.length === 0) return
    setEstimatingAll(true)
    setError('')
    setWaitingKeys(Object.fromEntries(eligible.map((item) => [item.key, true])))
    let estimated = 0
    const failures: string[] = []
    try {
      for (let index = 0; index < eligible.length; index += 1) {
        const item = eligible[index]!
        if (index > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 350))
        }
        const outcome = await analyzeDraft(item, { preserveTopError: true })
        if (outcome.ok) {
          estimated += 1
        } else {
          if (outcome.message) failures.push(`${item.name}: ${outcome.message}`)
          if (outcome.stopBatch) {
            const remaining = eligible.slice(index + 1)
            if (remaining.length > 0) {
              setAnalysisErrors((current) => ({
                ...current,
                ...Object.fromEntries(remaining.map((rem) => [rem.key, { kind: 'FAILED' as const, message: outcome.message ?? 'Nutrition estimation is unavailable.' }])),
              }))
            }
            break
          }
        }
      }
      if (failures.length > 0) {
        setError(estimated > 0
          ? `Estimated ${estimated} of ${eligible.length} items. ${failures[0]}`
          : failures[0]!)
      } else if (estimated > 0) {
        setSuccess(`Estimated nutrition for ${estimated} item${estimated === 1 ? '' : 's'}. Review portions and details before saving.`)
      }
    } finally {
      setWaitingKeys({})
      setEstimatingAll(false)
    }
  }

  async function estimateAllPending() {
    await runBatchEstimation(drafts.filter((item) => !item.analysis))
  }

  const { totals } = useMemo(() => summarizeSmartNutrition(drafts.map(itemNutrition)), [drafts])
  const allCandidates = useMemo(
    () => recognition.data ? selectRecognizedCandidates(recognition.data.topPredictions, drafts.map((item) => item.name)).allUnique : [],
    [recognition.data, drafts],
  )
  const existingDraftKeys = useMemo(() => new Set(drafts.map((item) => normalizeFoodTokenText(item.name))), [drafts])
  const unestimatedCount = useMemo(
    () => drafts.filter((item) => !item.analysis).length,
    [drafts],
  )

  async function save() {
    if (savingRef.current) return
    if (mealTimeError) { setError(mealTimeError); return }
    if (drafts.length === 0) { setError('Add at least one food item before continuing.'); return }
    if (drafts.some((item) => !item.name.trim())) { setError('Enter a food name for every meal item before saving.'); return }
    if (drafts.some((item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)) { setError('Check each food’s serving quantity. It must be greater than zero.'); return }
    let loggedAt: string
    try { loggedAt = localDateTimeToIso(selectedDate, mealTime, timeZone) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Choose a valid meal date and time.'); return }
    savingRef.current = true
    setError('')
    setSuccess('')
    setSaving(true)
    try {
      const payloadItems: SmartMealItemInput[] = drafts.map((item) => ({
        source: 'MANUAL',
        foodName: item.name,
        category: item.category,
        quantity: Number(item.quantity),
        servingUnit: item.servingUnit,
        ...(item.analysis?.analysisId ? { analysisId: item.analysis.analysisId } : {}),
      }))
      const resolvedCueDetail = eatingCue !== 'OVERATE' && eatingCueDetail && cueDetailOptions.some((option) => option.value === eatingCueDetail && option.parent === eatingCue)
        ? eatingCueDetail
        : undefined
      const payload: SmartMealWriteInput = {
        mealType, logType, loggedAt, timezone: timeZone, notes: notes.trim() || undefined, items: payloadItems,
        ...(logType === 'UNPLANNED' ? {
          eatingCue,
          ...(resolvedCueDetail ? { eatingCueDetail: resolvedCueDetail } : {}),
          ...(hungerLevel ? { hungerLevel: Number(hungerLevel) } : {}),
          ...(moodBefore.trim() ? { moodBefore: moodBefore.trim() } : {}),
          ...(moodAfter.trim() ? { moodAfter: moodAfter.trim() } : {}),
          ...(contextText.trim() ? { context: contextText.trim() } : notes.trim() ? { context: notes.trim() } : {}),
        } : {}),
      }
      const fingerprint = JSON.stringify(payload)
      const key = saveAttempt?.fingerprint === fingerprint ? saveAttempt.key : id()
      setSaveAttempt({ fingerprint, key })
      const response = await saveSmartMeal(payload, key)
      setSuccess(logType === 'UNPLANNED'
        ? response.replayed ? 'This Quick Log was already saved; its existing record was restored.' : response.syncStatus === 'READY' ? 'Quick Log meal and notes saved.' : 'Quick Log meal saved; additional notes are finishing saving.'
        : response.replayed ? 'This meal was already saved; the earlier result has been restored.' : 'Meal saved. You can find it in the Smart Meal history below.')
      onSaved?.(selectedDate)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['meals'] }),
        queryClient.invalidateQueries({ queryKey: ['postgres-meals'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-groups'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-meal-sync-failures'] }),
        queryClient.invalidateQueries({ queryKey: ['postgres-health'] }),
        queryClient.invalidateQueries({ queryKey: ['hybrid-unplanned-meals'] }),
      ])
      setDrafts([])
      setReview(false)
      setNotes('')
      setContextText('')
      setHungerLevel('')
      setMoodBefore('')
      setMoodAfter('')
      setPhoto(null)
      if (fileRef.current) fileRef.current.value = ''
      setSaveAttempt(null)
      setAnalysisErrors({})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The meal could not be saved. Retry with the same details to avoid duplicates.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent'
  const chosenMode = (next: Mode, label: string, Icon: typeof Camera) => <button type="button" onClick={() => updateMode(next)} aria-pressed={mode === next} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${mode === next ? 'bg-panel text-surface' : 'bg-cream text-ink hover:bg-accent-soft'}`}><Icon aria-hidden="true" className="size-4" />{label}</button>

  function renderDraftCard(item: DraftFood, showExpandedDetails: boolean) {
    const nutrients = itemNutrition(item)
    const isEstimated = item.analysis?.status === 'ESTIMATED'
    const isEstimating = Boolean(estimatingKeys[item.key])
    const isWaiting = Boolean(waitingKeys[item.key])
    const itemError = analysisErrors[item.key]
    const statusBadge = isEstimating
      ? { label: 'Estimating…', cls: 'bg-accent-soft text-ink' }
      : isWaiting
        ? { label: 'Waiting for estimation', cls: 'bg-screen text-muted' }
        : isEstimated
          ? { label: 'Estimated', cls: 'bg-cream text-ink' }
          : itemError
            ? { label: 'Estimation failed', cls: 'bg-accent-soft/80 text-ink' }
            : { label: 'Information unavailable', cls: 'bg-screen text-muted' }
    return (
      <article key={item.key} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="break-words font-semibold text-ink">{item.name}</h4>
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
              {item.recognition ? <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${item.recognition.lowConfidence ? 'bg-accent-soft/80 text-ink' : 'bg-cream text-muted'}`}>
                {item.recognition.lowConfidence ? `Low confidence · ${item.recognition.confidencePercent.toFixed(1)}%` : `${item.recognition.confidencePercent.toFixed(1)}% match`}
              </span> : null}
            </div>
            <p className="mt-1 text-xs text-muted">
              {item.recognition ? 'Recognized food' : 'Manual food'}
            </p>
            {item.recognition?.lowConfidence ? <p className="mt-1 flex items-center gap-1.5 text-xs text-accent">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              Low-confidence recognition. Check, edit, or remove this item.
            </p> : null}
          </div>
          <Button type="button" variant="light" icon={Trash2} aria-label={`Remove ${item.name}`} onClick={() => removeDraft(item.key)}>Remove</Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <label className="grid gap-1 text-xs font-medium text-ink">
            Food name
            <input className={inputClass} maxLength={180} value={item.name} onChange={(event) => updateDraft(item.key, { name: event.target.value })} />
          </label>
          <label className="grid gap-1 text-xs font-medium text-ink">
            Quantity
            <input className={inputClass} type="number" min="0.01" max="100000" step="any" value={item.quantity} onChange={(event) => updateDraft(item.key, { quantity: event.target.value })} />
          </label>
          <label className="grid gap-1 text-xs font-medium text-ink">
            Unit
            <select className={inputClass} value={item.servingUnit} onChange={(event) => updateDraft(item.key, { servingUnit: event.target.value })}>
              {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium text-ink">
            Preparation <span className="font-normal text-muted">Optional</span>
            <input className={inputClass} maxLength={180} value={item.preparationMethod} onChange={(event) => updateDraft(item.key, { preparationMethod: event.target.value })} placeholder="Cooked, roasted…" />
          </label>
          <label className="grid gap-1 text-xs font-medium text-ink">
            Ingredients <span className="font-normal text-muted">Optional, comma separated</span>
            <input className={inputClass} maxLength={600} value={item.ingredientsText} onChange={(event) => updateDraft(item.key, { ingredientsText: event.target.value })} placeholder="Rice, peas, spices" />
          </label>
          <div className="flex flex-col justify-center gap-2 xl:col-span-5">
            {(() => {
              const itemError = analysisErrors[item.key]
              return <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant={itemError?.kind === 'FAILED' ? 'sand' : 'light'} disabled={isEstimating || Boolean(item.analysis) || itemError?.kind === 'UNKNOWN'} loading={isEstimating} icon={itemError?.kind === 'FAILED' ? RotateCcw : Sparkles} onClick={() => void analyzeDraft(item)}>
                    {item.analysis ? 'Estimate attached' : isEstimating ? 'Estimating…' : itemError?.kind === 'FAILED' ? 'Retry estimate' : 'Estimate nutrition'}
                  </Button>
                  {itemError?.kind === 'UNKNOWN' ? (
                    <Button type="button" variant="sand" disabled={isEstimating} icon={RotateCcw} onClick={() => void analyzeDraft(item, { forceNewKey: true })}>
                      Start new estimate attempt
                    </Button>
                  ) : null}
                </div>
                {itemError ? (
                  <p role="alert" className="text-xs leading-5 text-accent">
                    {itemError.message}{itemError.kind === 'UNKNOWN' ? ' The prior request timed out; start a new attempt or keep nutrition unavailable.' : ''}
                  </p>
                ) : null}
              </>
            })()}
            <p className="text-xs leading-5 text-muted">
              {nutritionSourceText(item)}
              {item.analysis?.assumptions.length ? ` · Assumptions: ${item.analysis.assumptions.join('; ')}` : ''}
              {item.analysis?.uncertaintyNote ? ` · ${item.analysis.uncertaintyNote}` : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {coreNutrients.map(([key, label, unit]) => {
            const value = nutrients?.[key]
            return (
              <div key={key} className="rounded-lg bg-cream/70 p-2.5">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-ink">{formatSmartNutrient(value)}{value == null ? '' : ` ${unit}`}</p>
              </div>
            )
          })}
        </div>

        {showExpandedDetails ? (
          <details className="rounded-xl border border-line bg-screen/60 p-3 text-xs">
            <summary className="cursor-pointer font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Full nutrition details (vitamins, minerals &amp; more)</summary>
            <div className="mt-3 space-y-3">
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Fat &amp; sugar details</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {fatSugarDetails.map(([key, label, unit]) => {
                    const value = nutrients?.[key]
                    return <div key={key} className="rounded-lg bg-surface p-2"><p className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-xs font-semibold tabular-nums text-ink">{formatSmartNutrient(value)}{value == null ? '' : ` ${unit}`}</p></div>
                  })}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Vitamins</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {vitaminDetails.map(([key, label, unit]) => {
                    const value = nutrients?.[key]
                    return <div key={key} className="rounded-lg bg-surface p-2"><p className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-xs font-semibold tabular-nums text-ink">{formatSmartNutrient(value)}{value == null ? '' : ` ${unit}`}</p></div>
                  })}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Minerals</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {mineralDetails.map(([key, label, unit]) => {
                    const value = nutrients?.[key]
                    return <div key={key} className="rounded-lg bg-surface p-2"><p className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-xs font-semibold tabular-nums text-ink">{formatSmartNutrient(value)}{value == null ? '' : ` ${unit}`}</p></div>
                  })}
                </div>
              </div>
            </div>
          </details>
        ) : null}
      </article>
    )
  }

  return (
    <Card className="space-y-6 border border-line p-4 shadow-card sm:p-6 lg:p-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div><h2 className="text-xl font-semibold text-ink sm:text-2xl">Log a meal</h2><p className="mt-1 max-w-2xl text-sm text-muted">Add foods by photo or manual entry, then review before saving.</p></div>
        <Badge variant={logType === 'UNPLANNED' ? 'unplanned' : 'regular'}>{logType === 'UNPLANNED' ? 'Quick Log' : 'Regular meal'}</Badge>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1.5 text-sm font-medium text-ink">Meal type<select className={inputClass} value={mealType} onChange={(event) => setMealType(event.target.value as MealCategory)}>{categories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm font-medium text-ink">Entry type<select className={inputClass} value={logType} onChange={(event) => setLogType(event.target.value as LogType)}><option value="REGULAR">Regular meal</option><option value="UNPLANNED">Unplanned · Quick Log</option></select></label>
        <label className="grid gap-1.5 text-sm font-medium text-ink">Date<input type="date" className={inputClass} value={selectedDate} onChange={(event) => onDateChange(event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm font-medium text-ink">Time<input type="time" className={inputClass} value={mealTime} onChange={(event) => setMealTime(event.target.value)} /></label>
      </div>
      <p className="text-xs text-muted">
        Allowed time for {MEAL_TIME_RULES[mealType].label}: {MEAL_TIME_RULES[mealType].windowText}.
      </p>
      {mealTimeError ? (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-accent bg-accent-soft/70 p-3 text-sm text-ink">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {mealTimeError}
        </p>
      ) : null}
      {logType === 'UNPLANNED' ? <div className="space-y-3 rounded-2xl border border-line bg-cream/40 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1.5 text-sm font-medium text-ink">Eating cue
            <select className={inputClass} value={eatingCue} onChange={(event) => {
              const next = event.target.value as CueValue
              setEatingCue(next)
              if (next === 'OVERATE') setEatingCueDetail('')
              else {
                const firstDetail = cueDetailOptions.find((option) => option.parent === next)
                setEatingCueDetail(firstDetail?.value ?? '')
              }
            }}>
              {cues.map((cue) => <option key={cue.value} value={cue.value}>{cue.label}</option>)}
            </select>
          </label>
          {eatingCue !== 'OVERATE' ? <label className="grid gap-1.5 text-sm font-medium text-ink">Cue detail <span className="font-normal text-muted">Optional</span>
            <select className={inputClass} value={eatingCueDetail} onChange={(event) => setEatingCueDetail(event.target.value as CueDetailValue | '')}>
              <option value="">Not specified</option>
              {cueDetailOptions.filter((option) => option.parent === eatingCue).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label> : null}
          <label className="grid gap-1.5 text-sm font-medium text-ink">Hunger level (1–5) <span className="font-normal text-muted">Optional</span>
            <select className={inputClass} value={hungerLevel} onChange={(event) => setHungerLevel(event.target.value)}>
              <option value="">Not recorded</option>
              {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-ink">Mood before <span className="font-normal text-muted">Optional</span>
            <select className={inputClass} value={moodBefore} onChange={(event) => setMoodBefore(event.target.value)}>
              <option value="">Not recorded</option>
              {moods.map((mood) => <option key={mood} value={mood}>{mood}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-ink">Mood after <span className="font-normal text-muted">Optional</span>
            <select className={inputClass} value={moodAfter} onChange={(event) => setMoodAfter(event.target.value)}>
              <option value="">Not recorded</option>
              {moods.map((mood) => <option key={mood} value={mood}>{mood}</option>)}
            </select>
          </label>
        </div>
        <label className="grid gap-1.5 text-sm font-medium text-ink">Situational context <span className="font-normal text-muted">Optional</span>
          <input className={inputClass} maxLength={1000} value={contextText} onChange={(event) => setContextText(event.target.value)} placeholder="e.g. Working late at desk" />
        </label>
      </div> : null}
      <label className="grid gap-1.5 text-sm font-medium text-ink">Meal notes <span className="font-normal text-muted">Optional</span><textarea className="min-h-20 w-full rounded-xl border border-line bg-surface p-3 text-sm outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything you would like to remember about this meal?" /></label>

      {!review ? <section className="space-y-4" aria-labelledby="add-food-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h3 id="add-food-title" className="font-semibold text-ink">Add food</h3></div><div className="flex flex-wrap gap-2">{chosenMode('image', 'Recognize image', Camera)}{chosenMode('manual', 'Manual entry', Utensils)}</div></div>

        {mode === 'image' ? <form onSubmit={recognizeImage} className="grid gap-4 rounded-2xl border border-dashed border-line bg-cream/50 p-4 sm:grid-cols-[minmax(12rem,0.8fr)_1.2fr] sm:p-5">
          <div className="flex min-h-48 flex-col items-center justify-center overflow-hidden rounded-xl bg-surface p-3 text-center">
            {previewUrl ? <img src={previewUrl} alt="Selected meal preview" className="max-h-64 w-full rounded-lg object-contain" /> : <><ImagePlus aria-hidden="true" className="size-8 text-muted" /><p className="mt-2 text-sm font-medium text-ink">Upload or take a food photo</p><p className="text-xs text-muted">JPEG or PNG</p></>}
          </div>
          <div className="flex flex-col justify-center gap-3">
            <label className="sr-only" htmlFor="smart-meal-image">Meal image</label>
            <input ref={fileRef} id="smart-meal-image" type="file" accept="image/jpeg,image/png" capture="environment" onChange={handleImageSelected} className="block w-full text-sm text-muted file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-panel file:px-3 file:font-medium file:text-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
            <label className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3 text-xs leading-5 text-ink">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" checked={imageConsent} onChange={(event) => setImageConsent(event.target.checked)} />
              <span>Allow sending meal photos for food recognition. You will review all food names, portions, and nutrition before saving.</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="dark" loading={recognition.isPending} disabled={!photo || !imageConsent || recognition.isPending} icon={Camera}>
                {recognition.isPending ? 'Recognizing food…' : 'Analyze image'}
              </Button>
              {photo ? <Button type="button" variant="light" icon={X} onClick={() => { setPhoto(null); recognition.reset(); if (fileRef.current) fileRef.current.value = '' }}>Remove image</Button> : null}
            </div>
            {recognition.isPending ? <p role="status" className="text-xs font-medium text-muted">
              Identifying foods in your photo…
            </p> : null}
            {recognition.data ? <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-ink">Recognized foods</p>
                {allCandidates.some((candidate) => !existingDraftKeys.has(candidate.normalizedKey)) ? (
                  <Button type="button" variant="light" className="min-h-8 px-2.5 text-xs" onClick={() => void addRecognizedCandidates(allCandidates.filter((candidate) => !existingDraftKeys.has(candidate.normalizedKey)))}>
                    Add remaining items
                  </Button>
                ) : null}
              </div>
              {allCandidates.map((candidate) => {
                const alreadyAdded = existingDraftKeys.has(candidate.normalizedKey)
                return <div key={`${candidate.class_index}-${candidate.food_name}`} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{candidate.displayName}</p>
                    <p className="text-xs text-muted">{candidate.confidence_percent.toFixed(1)}% match{candidate.confidence_percent < LOW_CONFIDENCE_THRESHOLD ? ' · low confidence' : ''}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-xs font-semibold text-ink"><Check aria-hidden="true" className="size-3.5" />Added</span>
                    ) : (
                      <Button type="button" variant="light" className="min-h-9 px-3 text-xs" icon={Plus} onClick={() => void addRecognizedCandidates([candidate])}>Add to meal</Button>
                    )}
                    <Button type="button" variant="sand" className="min-h-9 px-3 text-xs" onClick={() => prefillManualFood(candidate.displayName)}>Edit manually</Button>
                  </div>
                </div>
              })}
            </div> : null}
          </div>
        </form> : null}

        {mode === 'manual' ? <form onSubmit={addManualFood} className="grid gap-3 rounded-2xl bg-cream/60 p-4 sm:grid-cols-4"><label className="grid gap-1.5 text-sm font-medium text-ink sm:col-span-2">Food name<input autoComplete="off" className={inputClass} maxLength={180} value={manual.name} onChange={(event) => setManual((old) => ({ ...old, name: event.target.value }))} placeholder="e.g. homemade vegetable upma" required /></label><label className="grid gap-1.5 text-sm font-medium text-ink">Category<input className={inputClass} maxLength={80} value={manual.category} onChange={(event) => setManual((old) => ({ ...old, category: event.target.value }))} /></label><label className="grid gap-1.5 text-sm font-medium text-ink">Serving unit<select className={inputClass} value={manual.unit} onChange={(event) => setManual((old) => ({ ...old, unit: event.target.value }))}>{units.map((unit) => <option key={unit}>{unit}</option>)}</select></label><div className="flex items-end sm:col-span-4"><Button type="submit" variant="dark" icon={Plus}>Add food</Button></div></form> : null}

        {drafts.length > 0 ? <div className="space-y-3 rounded-2xl border border-line bg-screen/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Meal items ({drafts.length})</p>
            </div>
            {unestimatedCount > 0 ? (
              <Button type="button" variant="sand" className="min-h-9 px-3 text-xs" icon={Sparkles} loading={estimatingAll} disabled={estimatingAll || busyAnalysis !== null} onClick={() => void estimateAllPending()}>
                Estimate nutrition ({unestimatedCount})
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3">
            {drafts.map((item) => renderDraftCard(item, false))}
          </div>
        </div> : null}
      </section> : <section className="space-y-4" aria-labelledby="review-title"><div><h3 id="review-title" className="font-semibold text-ink">Review meal</h3><p className="text-sm text-muted">Confirm food items, portions, and nutrition before saving.</p></div>
        <div className="grid gap-3">{drafts.map((item) => renderDraftCard(item, true))}</div>
        <Card className="space-y-3 bg-cream/60 p-4 shadow-none"><div className="flex items-center gap-2"><Utensils aria-hidden="true" className="size-4 text-muted"/><h4 className="font-semibold text-ink">Nutrition totals</h4></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{coreNutrients.map(([key, label, unit]) => <div key={key} className="rounded-lg bg-surface p-2.5"><p className="text-[10px] uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums text-ink">{formatSmartNutrient(totals[key])}{totals[key] == null ? '' : ` ${unit}`}</p></div>)}</div><details className="rounded-xl border border-line bg-surface/80 p-3 text-xs"><summary className="cursor-pointer font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Additional nutrition details ({detailNutrients.length})</summary><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">{detailNutrients.map(([key, label, unit]) => <div key={key} className="rounded-lg bg-screen p-2"><p className="text-[10px] uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-xs font-semibold tabular-nums text-ink">{formatSmartNutrient(totals[key])}{totals[key] == null ? '' : ` ${unit}`}</p></div>)}</div></details></Card>
      </section>}

      {success ? <p role="status" className="rounded-xl border border-line bg-cream p-3 text-sm text-ink">{success}</p> : null}
      {error ? <p role="alert" className="flex items-start gap-2 rounded-xl border border-accent bg-accent-soft/70 p-3 text-sm text-ink"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}</p> : null}
      {!review ? <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-muted">{drafts.length} {drafts.length === 1 ? 'item' : 'items'}</p><Button variant="accent" icon={Check} disabled={!drafts.length || Boolean(mealTimeError)} onClick={() => { if (mealTimeError) { setError(mealTimeError); return } setReview(true); setError(''); setSuccess('') }}>Review meal</Button></div>
        : <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between"><Button variant="light" icon={RotateCcw} disabled={saving} onClick={() => setReview(false)}>Back to editing</Button><div className="flex flex-col gap-2 sm:flex-row"><Button variant="light" disabled={saving} onClick={() => { setDrafts([]); setAnalysisErrors({}); setReview(false); setError(''); setSuccess('') }}>Reset</Button><Button variant="dark" icon={Check} loading={saving} disabled={saving || Boolean(mealTimeError)} onClick={() => void save()}>Confirm &amp; save meal</Button></div></div>}
    </Card>
  )
}

export default SmartMealComposer
