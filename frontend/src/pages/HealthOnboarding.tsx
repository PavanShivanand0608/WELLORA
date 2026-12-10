import { useMemo, useState } from 'react'
import { Activity, CalendarDays, ChevronLeft, ChevronRight, Ruler, Scale, ShieldCheck, Target, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button, Card } from '../components/ui'
import { useHealthAssessment, useSaveHealthAssessment } from '../hooks/useHealthAssessment'
import type { ActivityLevel, BodyGoal, GenderIdentity, HealthAssessmentInput, HealthAssessmentResponse, WorkoutDuration } from '../types/healthAssessment'

const controlClass = 'min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent'
const textClass = 'min-h-12 w-full rounded-tile border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent'
const todayIsoDate = new Date().toISOString().slice(0, 10)

const steps = [
  { title: 'Weight information', detail: 'Current weight and your personal target.', icon: Scale },
  { title: 'Height', detail: 'A measurement used for BMI and optional estimates.', icon: Ruler },
  { title: 'Gender and estimate choice', detail: 'Profile identity is separate from an equation coefficient.', icon: UserRound },
  { title: 'Date of birth', detail: 'Age is calculated from this date for safety checks.', icon: CalendarDays },
  { title: 'Activity and workouts', detail: 'Workout duration is recorded separately from daily activity.', icon: Activity },
  { title: 'Body goal', detail: 'Choose your preference; it is not a prescription.', icon: Target },
  { title: 'Food preferences and safety', detail: 'Your answers remain private to your account.', icon: ShieldCheck },
  { title: 'Review', detail: 'Check your answers and available estimates.', icon: ShieldCheck },
] as const

interface Draft {
  currentWeightKg: string
  targetWeightKg: string
  heightCm: string
  gender: '' | GenderIdentity
  sexForEquation: '' | 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY'
  dateOfBirth: string
  activityLevel: '' | ActivityLevel
  workoutDuration: '' | WorkoutDuration
  workoutDaysPerWeek: string
  bodyGoal: '' | BodyGoal
  targetTimelineWeeks: string
  foodStyle: 'NOT_SET' | 'VEGETARIAN' | 'NON_VEGETARIAN' | 'VEGAN'
  allergies: string
  dietaryPreferences: string
  foodsToAvoid: string
  foodPreferencesReviewed: boolean
  pregnancyStatus: '' | 'NO' | 'YES' | 'PREFER_NOT_TO_SAY'
  relevantConditionStatus: '' | 'NO' | 'YES' | 'PREFER_NOT_TO_SAY'
}

const emptyDraft: Draft = {
  currentWeightKg: '', targetWeightKg: '', heightCm: '', gender: '', sexForEquation: '', dateOfBirth: '',
  activityLevel: '', workoutDuration: '', workoutDaysPerWeek: '', bodyGoal: '', targetTimelineWeeks: '',
  foodStyle: 'NOT_SET', allergies: '', dietaryPreferences: '', foodsToAvoid: '', foodPreferencesReviewed: false,
  pregnancyStatus: '', relevantConditionStatus: '',
}

function legacyActivity(value: string | null | undefined): Draft['activityLevel'] {
  if (!value) return ''
  if (value === 'LOW') return 'SEDENTARY'
  if (value === 'MODERATE') return 'MODERATELY_ACTIVE'
  if (value === 'HIGH') return 'VERY_ACTIVE'
  return value as Draft['activityLevel']
}

function mappedBodyGoal(value: HealthAssessmentResponse['assessment']['goalType']): Draft['bodyGoal'] {
  if (value === 'LOSE') return 'LEAN'
  if (value === 'GAIN') return 'BULK'
  if (value === 'MAINTAIN') return 'MAINTAIN'
  return ''
}

function listText(items: string[] | undefined) { return items?.join(', ') ?? '' }
function numberOrNull(value: string) { return value.trim() === '' ? null : Number(value) }
function commaList(value: string) { return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))] }

function draftFromResponse(response: HealthAssessmentResponse): Draft {
  const assessment = response.assessment
  const gender = response.profile.gender
  return {
    currentWeightKg: response.profile.weightKg == null ? '' : String(response.profile.weightKg),
    targetWeightKg: assessment.targetWeightKg == null ? (response.profile.weightKg == null ? '' : String(response.profile.weightKg)) : String(assessment.targetWeightKg),
    heightCm: response.profile.heightCm == null ? '' : String(response.profile.heightCm),
    gender: gender === 'MALE' || gender === 'FEMALE' || gender === 'OTHER' || gender === 'PREFER_NOT_TO_SAY' ? gender : '',
    sexForEquation: response.profile.sexForEquation ?? '',
    dateOfBirth: response.profile.dateOfBirth ?? '',
    activityLevel: legacyActivity(response.profile.activityLevel),
    workoutDuration: assessment.workoutDuration ?? '',
    workoutDaysPerWeek: assessment.workoutDaysPerWeek == null ? '' : String(assessment.workoutDaysPerWeek),
    bodyGoal: assessment.bodyGoal ?? mappedBodyGoal(assessment.goalType),
    targetTimelineWeeks: assessment.targetTimelineWeeks == null ? '' : String(assessment.targetTimelineWeeks),
    foodStyle: response.foodPreferences.foodStyle,
    allergies: listText(response.foodPreferences.allergies),
    dietaryPreferences: listText(response.foodPreferences.dietaryPreferences),
    foodsToAvoid: listText(response.foodPreferences.foodsToAvoid),
    foodPreferencesReviewed: assessment.foodPreferencesReviewed ?? false,
    pregnancyStatus: assessment.pregnancyStatus ?? '',
    relevantConditionStatus: assessment.relevantConditionStatus ?? '',
  }
}

function toPayload(draft: Draft): HealthAssessmentInput {
  const bodyGoal = draft.bodyGoal || undefined
  const goalType = bodyGoal === 'LEAN' ? 'LOSE' : bodyGoal === 'BULK' ? 'GAIN' : bodyGoal ? 'MAINTAIN' : undefined
  return {
    dateOfBirth: draft.dateOfBirth || null,
    gender: draft.gender || null,
    sexForEquation: draft.sexForEquation || null,
    heightCm: numberOrNull(draft.heightCm),
    weightKg: numberOrNull(draft.currentWeightKg),
    activityLevel: draft.activityLevel || null,
    workoutDuration: draft.workoutDuration || null,
    workoutDaysPerWeek: numberOrNull(draft.workoutDaysPerWeek),
    ...(bodyGoal ? { bodyGoal } : {}),
    ...(goalType ? { goalType } : {}),
    targetWeightKg: numberOrNull(draft.targetWeightKg),
    targetTimelineWeeks: numberOrNull(draft.targetTimelineWeeks),
    foodStyle: draft.foodStyle,
    allergies: commaList(draft.allergies),
    dietaryPreferences: commaList(draft.dietaryPreferences),
    foodsToAvoid: commaList(draft.foodsToAvoid),
    foodPreferencesReviewed: draft.foodPreferencesReviewed,
    ...(draft.pregnancyStatus ? { pregnancyStatus: draft.pregnancyStatus } : {}),
    ...(draft.relevantConditionStatus ? { relevantConditionStatus: draft.relevantConditionStatus } : {}),
  }
}

function validateDraft(draft: Draft, step: number, final = false): string[] {
  const errors: string[] = []
  const currentWeight = numberOrNull(draft.currentWeightKg)
  const targetWeight = numberOrNull(draft.targetWeightKg)
  const height = numberOrNull(draft.heightCm)
  const days = numberOrNull(draft.workoutDaysPerWeek)
  const timeline = numberOrNull(draft.targetTimelineWeeks)

  if ((step === 0 || final) && (!Number.isFinite(currentWeight) || currentWeight! < 1 || currentWeight! > 500)) errors.push('Current weight must be between 1 and 500 kg.')
  if ((step === 0 || final) && (!Number.isFinite(targetWeight) || targetWeight! < 1 || targetWeight! > 500)) errors.push('Goal weight must be between 1 and 500 kg.')
  if ((step === 1 || final) && (!Number.isFinite(height) || height! < 50 || height! > 250)) errors.push('Height must be between 50 and 250 cm.')
  if ((step === 2 || final) && (!draft.gender || !draft.sexForEquation)) errors.push('Choose a gender response and an equation option. You may decline the equation estimate.')
  if ((step === 3 || final) && !validDateOfBirth(draft.dateOfBirth)) errors.push('Enter a valid date of birth that is not in the future and is within 120 years.')
  if ((step === 4 || final) && (!draft.activityLevel || !draft.workoutDuration || !Number.isInteger(days) || days! < 0 || days! > 7)) errors.push('Choose your activity level, workout duration, and 0–7 workout days per week.')
  if ((step === 4 || final) && draft.workoutDuration === 'NONE' && days !== 0) errors.push('“No workout” must be paired with 0 workout days per week.')
  if ((step === 4 || final) && draft.workoutDuration && draft.workoutDuration !== 'NONE' && days === 0) errors.push('Select at least one workout day or choose “No workout”.')
  if ((step === 5 || final) && !draft.bodyGoal) errors.push('Choose a body goal.')
  if ((step === 5 || final) && draft.bodyGoal === 'LEAN' && currentWeight != null && targetWeight != null && targetWeight >= currentWeight) errors.push('Lean maps to a weight-loss preference. Your goal weight must be below current weight, or choose a different body goal.')
  if ((step === 5 || final) && draft.bodyGoal === 'BULK' && currentWeight != null && targetWeight != null && targetWeight <= currentWeight) errors.push('Bulk maps to a weight-gain preference. Your goal weight must be above current weight, or choose a different body goal.')
  if (draft.targetTimelineWeeks && (!Number.isInteger(timeline) || timeline! < 1 || timeline! > 520)) errors.push('Preferred timeline must be 1–520 whole weeks.')
  if ((step === 6 || final) && (!draft.pregnancyStatus || !draft.relevantConditionStatus || !draft.foodPreferencesReviewed)) errors.push('Answer both safety questions and confirm that you reviewed your food preferences.')
  return [...new Set(errors)]
}

function validDateOfBirth(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year!, month! - 1, day!))
  const today = new Date().toISOString().slice(0, 10)
  return parsed.toISOString().slice(0, 10) === value && value <= today && year! >= new Date().getUTCFullYear() - 120
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="grid gap-2 text-sm font-medium text-ink">{label}{hint ? <span className="text-xs font-normal text-muted">{hint}</span> : null}{children}</label>
}

function HealthOnboarding() {
  const navigate = useNavigate()
  const query = useHealthAssessment()
  const saveAssessment = useSaveHealthAssessment()
  const [step, setStep] = useState(0)
  const [draftOverride, setDraftOverride] = useState<Draft | null>(null)
  const draft = draftOverride ?? (query.data ? draftFromResponse(query.data) : emptyDraft)
  const [errors, setErrors] = useState<string[]>([])
  const [notice, setNotice] = useState('')

  const estimate = query.data?.estimate
  const macroPreview = useMemo(() => {
    const calories = estimate?.dailyCalorieTargetKcal
    if (calories == null) return null
    return { protein: Math.round(calories * 0.2 / 4), carbs: Math.round(calories * 0.5 / 4), fat: Math.round(calories * 0.3 / 9) }
  }, [estimate?.dailyCalorieTargetKcal])

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraftOverride((current) => ({ ...(current ?? (query.data ? draftFromResponse(query.data) : emptyDraft)), [key]: value }))
    setErrors([])
    setNotice('')
  }

  async function persist(completing: boolean, advance = false) {
    const nextErrors = validateDraft(draft, step, completing)
    setErrors(nextErrors)
    if (nextErrors.length) return
    setNotice('')
    try {
      const response = await saveAssessment.mutateAsync(toPayload(draft))
      setDraftOverride(draftFromResponse(response))
      if (completing && response.completion.complete) {
        setNotice('Assessment saved. Estimates remain separate from your configured nutrition goals.')
        navigate('/dashboard', { replace: true })
      } else if (completing) {
        setNotice(`Your answers were saved. Still needed: ${response.completion.missingFields.join(', ')}.`)
      } else if (advance) {
        setStep((current) => Math.min(current + 1, steps.length - 1))
        setNotice('Progress saved. You can resume this assessment after signing in again.')
      } else {
        setNotice('Progress saved. You can resume this assessment after signing in again.')
      }
    } catch (error) {
      setNotice(error instanceof Error ? `Your assessment could not be saved: ${error.message}` : 'Your assessment could not be saved. Please try again.')
    }
  }

  const active = steps[step]!
  const StepIcon = active.icon
  const equation = draft.sexForEquation === 'MALE' ? 'Male coefficient' : draft.sexForEquation === 'FEMALE' ? 'Female coefficient' : 'Declined'

  return (
    <main className="mx-auto min-w-0 max-w-3xl space-y-5 sm:space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.17em] text-muted">Your health profile</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-ink sm:text-4xl">Wellness assessment</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">A step-by-step questionnaire you can pause and resume. Answers are saved to your account; estimates are informational and not medical advice.</p>
      </header>

      <Card className="space-y-3 p-4 sm:p-5" aria-label={`Step ${step + 1} of ${steps.length}`}>
        <div className="flex items-center justify-between gap-3 text-sm"><span className="font-semibold text-ink">Step {step + 1} of {steps.length}</span><span className="text-muted">{active.title}</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-sand" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1} aria-label="Assessment progress"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      </Card>

      {query.isLoading ? <Card role="status" className="p-4 text-sm text-muted">Loading your saved assessment…</Card> : null}
      {query.error ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-4 text-sm text-ink">Your assessment could not be loaded: {query.error.message}</p> : null}
      {notice ? <p role="status" aria-live="polite" className="rounded-tile border border-line bg-accent-soft/60 p-4 text-sm text-ink">{notice}</p> : null}
      {errors.length ? <div role="alert" className="rounded-tile border border-accent bg-accent-soft/60 p-4 text-sm text-ink"><p className="font-semibold">Review these answers</p><ul className="mt-2 list-inside list-disc space-y-1">{errors.map((error) => <li key={error}>{error}</li>)}</ul></div> : null}

      <Card className="space-y-5 p-4 sm:p-6">
        <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-tile bg-cream text-panel"><StepIcon aria-hidden="true" className="size-5" /></span><div><h2 className="font-semibold text-ink">{active.title}</h2><p className="mt-1 text-sm leading-5 text-muted">{active.detail}</p></div></div>

        {step === 0 ? <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Current weight" hint="Kilograms"><input className={controlClass} type="number" min="1" max="500" step="0.1" value={draft.currentWeightKg} onChange={(event) => update('currentWeightKg', event.target.value)} /></Field>
          <Field label="Goal weight" hint="Your personal target, not a medical recommendation"><input className={controlClass} type="number" min="1" max="500" step="0.1" value={draft.targetWeightKg} onChange={(event) => update('targetWeightKg', event.target.value)} /></Field>
          <p className="text-xs leading-5 text-muted sm:col-span-2">Weight-change targets are preferences. WELLORA will not automatically turn these numbers into a calorie prescription.</p>
        </div> : null}

        {step === 1 ? <Field label="Height" hint="Centimetres"><input className={controlClass} type="number" min="50" max="250" step="0.1" value={draft.heightCm} onChange={(event) => update('heightCm', event.target.value)} /></Field> : null}

        {step === 2 ? <div className="grid gap-4">
          <Field label="Gender"><select className={controlClass} value={draft.gender} onChange={(event) => update('gender', event.target.value as Draft['gender'])}><option value="">Choose an option</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></Field>
          <Field label="Sex coefficient for Mifflin–St Jeor estimate" hint="This is separate from gender identity. The equation uses a coefficient; declining means no corresponding calorie estimate is shown."><select className={controlClass} value={draft.sexForEquation} onChange={(event) => update('sexForEquation', event.target.value as Draft['sexForEquation'])}><option value="">Choose or decline</option><option value="FEMALE">Female coefficient</option><option value="MALE">Male coefficient</option><option value="PREFER_NOT_TO_SAY">Decline — withhold estimate</option></select></Field>
        </div> : null}

        {step === 3 ? <div className="space-y-3"><Field label="Date of birth" hint="Age is calculated automatically. The date is stored as a date-only value so it cannot shift across time zones."><input className={controlClass} type="date" max={todayIsoDate} value={draft.dateOfBirth} onChange={(event) => update('dateOfBirth', event.target.value)} /></Field><p className="text-xs leading-5 text-muted">For people under 18 and other safety-sensitive circumstances, automated weight-change calorie targets are withheld.</p></div> : null}

        {step === 4 ? <div className="grid gap-4">
          <Field label="Usual activity level" hint="This estimate is separate from workout duration."><select className={controlClass} value={draft.activityLevel} onChange={(event) => update('activityLevel', event.target.value as Draft['activityLevel'])}><option value="">Choose activity level</option><option value="SEDENTARY">Sedentary · 1.2</option><option value="LIGHTLY_ACTIVE">Lightly Active · 1.375</option><option value="MODERATELY_ACTIVE">Moderately Active · 1.55</option><option value="VERY_ACTIVE">Very Active · 1.725</option><option value="EXTRA_ACTIVE">Extra Active · 1.9</option></select></Field>
          <Field label="Workout duration per workout day"><select className={controlClass} value={draft.workoutDuration} onChange={(event) => update('workoutDuration', event.target.value as Draft['workoutDuration'])}><option value="">Choose duration</option><option value="NONE">No workout</option><option value="UNDER_30_MIN">Less than 30 minutes</option><option value="30_TO_60_MIN">30 minutes to 1 hour</option><option value="1_TO_2_HOURS">1–2 hours</option><option value="2_TO_3_HOURS">2–3 hours</option><option value="OVER_3_HOURS">More than 3 hours</option></select></Field>
          <Field label="How many days per week do you work out?" hint="Choose 0–7. Workout duration alone does not determine activity level."><input className={controlClass} type="number" min="0" max="7" step="1" value={draft.workoutDaysPerWeek} onChange={(event) => update('workoutDaysPerWeek', event.target.value)} /></Field>
        </div> : null}

        {step === 5 ? <div className="grid gap-4">
          <Field label="Body goal"><select className={controlClass} value={draft.bodyGoal} onChange={(event) => update('bodyGoal', event.target.value as Draft['bodyGoal'])}><option value="">Choose a goal</option><option value="LEAN">Lean</option><option value="BULK">Bulk</option><option value="MAINTAIN">Maintain</option><option value="IMPROVE_FITNESS">Improve Fitness</option></select></Field>
          {draft.bodyGoal === 'LEAN' ? <p className="text-xs leading-5 text-muted">Lean maps to a weight-loss preference. The goal weight must be below current weight; this selection does not create an automatic calorie adjustment.</p> : null}
          {draft.bodyGoal === 'BULK' ? <p className="text-xs leading-5 text-muted">Bulk maps to a weight-gain preference. The goal weight must be above current weight; this selection does not create an automatic calorie adjustment.</p> : null}
          {draft.bodyGoal === 'IMPROVE_FITNESS' ? <p className="text-xs leading-5 text-muted">Improve Fitness maps to maintenance for the estimate and does not apply an automatic weight-change adjustment.</p> : null}
          {draft.bodyGoal && draft.bodyGoal !== 'MAINTAIN' && draft.bodyGoal !== 'IMPROVE_FITNESS' ? <Field label="Preferred goal timeline" hint="Optional, in whole weeks"><input className={controlClass} type="number" min="1" max="520" step="1" value={draft.targetTimelineWeeks} onChange={(event) => update('targetTimelineWeeks', event.target.value)} /></Field> : null}
        </div> : null}

        {step === 6 ? <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pregnancy or breastfeeding"><select className={controlClass} value={draft.pregnancyStatus} onChange={(event) => update('pregnancyStatus', event.target.value as Draft['pregnancyStatus'])}><option value="">Choose a response</option><option value="NO">No</option><option value="YES">Yes</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></Field>
            <Field label="A medical condition or eating-disorder concern that may affect nutrition or weight guidance?" hint="No diagnosis or details are requested. A yes/undisclosed response pauses automated calorie estimates."><select className={controlClass} value={draft.relevantConditionStatus} onChange={(event) => update('relevantConditionStatus', event.target.value as Draft['relevantConditionStatus'])}><option value="">Choose a response</option><option value="NO">No</option><option value="YES">Yes</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></Field>
            <Field label="Dietary preference"><select className={controlClass} value={draft.foodStyle} onChange={(event) => update('foodStyle', event.target.value as Draft['foodStyle'])}><option value="NOT_SET">No preference / not set</option><option value="VEGETARIAN">Vegetarian</option><option value="NON_VEGETARIAN">Non-vegetarian</option><option value="VEGAN">Vegan</option></select></Field>
            <Field label="Food allergies" hint="Comma-separated. Leave blank to confirm none."><textarea className={textClass} rows={2} value={draft.allergies} onChange={(event) => update('allergies', event.target.value)} placeholder="e.g. peanuts, sesame" /></Field>
            <Field label="Dietary preferences" hint="Optional, comma-separated"><textarea className={textClass} rows={2} value={draft.dietaryPreferences} onChange={(event) => update('dietaryPreferences', event.target.value)} placeholder="e.g. gluten-free" /></Field>
            <Field label="Foods to avoid" hint="Optional, comma-separated"><textarea className={textClass} rows={2} value={draft.foodsToAvoid} onChange={(event) => update('foodsToAvoid', event.target.value)} placeholder="Foods you choose to avoid" /></Field>
          </div>
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-tile border border-line bg-screen px-3 py-2 text-sm text-ink"><input type="checkbox" checked={draft.foodPreferencesReviewed} onChange={(event) => update('foodPreferencesReviewed', event.target.checked)} className="size-4 accent-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />I reviewed the food style, allergy, and restriction answers above.</label>
        </div> : null}

        {step === 7 ? <div className="space-y-5">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Review label="Current / goal weight" value={`${draft.currentWeightKg || '—'} kg / ${draft.targetWeightKg || '—'} kg`} />
            <Review label="Height" value={`${draft.heightCm || '—'} cm`} />
            <Review label="Gender" value={draft.gender || 'Not selected'} />
            <Review label="Equation choice" value={equation} />
            <Review label="Date of birth" value={draft.dateOfBirth || 'Not entered'} />
            <Review label="Activity" value={draft.activityLevel?.replaceAll('_', ' ') || 'Not selected'} />
            <Review label="Workout" value={`${draft.workoutDuration?.replaceAll('_', ' ') || 'Not selected'} · ${draft.workoutDaysPerWeek || '—'} days/week`} />
            <Review label="Body goal" value={draft.bodyGoal?.replaceAll('_', ' ') || 'Not selected'} />
          </dl>
          <div className="rounded-tile border border-line bg-screen p-4">
            <p className="font-semibold text-ink">Estimate preview</p>
            {estimate?.bmi != null ? <p className="mt-2 text-sm text-ink">BMI: {estimate.bmi} · {estimate.bmiInterpretation?.replaceAll('_', ' ').toLowerCase() ?? 'no age-specific category available'}</p> : null}
            <p className="mt-2 text-sm leading-6 text-muted">{estimate?.explanation ?? 'Save the assessment to calculate any eligible estimate.'}</p>
            {estimate?.restingEnergyKcal != null ? <p className="mt-2 text-sm text-ink">Estimated REE {estimate.restingEnergyKcal.toLocaleString()} kcal · estimated maintenance {estimate.maintenanceCaloriesKcal?.toLocaleString() ?? 'unavailable'} kcal</p> : null}
            {macroPreview ? <p className="mt-2 text-sm text-ink">Illustrative 20/50/30 macro split: {macroPreview.protein} g protein · {macroPreview.carbs} g carbohydrate · {macroPreview.fat} g fat. This preview is not saved to your configured goals.</p> : null}
            <p className="mt-2 text-xs leading-5 text-muted">Mifflin–St Jeor estimates REE; maintenance is REE multiplied by the selected factor. These are estimates, not prescriptions. An equation coefficient is required to calculate calories; if declined, no calorie or macro estimate is shown. Weight-change targets remain unavailable until the approved validated adjustment model is implemented. Existing manual goals are not changed.</p>
          </div>
          <p className="text-xs leading-5 text-muted">For children and adolescents, BMI interpretation requires age- and sex-specific percentiles not calculated here. Users under 19, over 78, or who report/decline pregnancy or a relevant health condition do not receive calorie estimates.</p>
        </div> : null}
      </Card>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2">
          <Button type="button" variant="light" disabled={step === 0 || saveAssessment.isPending} onClick={() => { setErrors([]); setStep((current) => Math.max(0, current - 1)) }}><ChevronLeft aria-hidden="true" className="size-4" />Back</Button>
          <Button type="button" variant="light" disabled={saveAssessment.isPending || query.isLoading} loading={saveAssessment.isPending} onClick={() => void persist(false)}>Save progress</Button>
        </div>
        {step < steps.length - 1 ? <Button type="button" variant="dark" disabled={saveAssessment.isPending || query.isLoading} loading={saveAssessment.isPending} onClick={() => void persist(false, true)}>Save and continue<ChevronRight aria-hidden="true" className="size-4" /></Button> : <Button type="button" variant="accent" disabled={saveAssessment.isPending || query.isLoading} loading={saveAssessment.isPending} onClick={() => void persist(true)}>Complete assessment</Button>}
      </div>
      <p className="text-xs text-muted">You can leave and return later. Saved answers remain associated with your authenticated account.</p>
    </main>
  )
}

function Review({ label, value }: { label: string; value: string }) {
  return <div className="rounded-tile border border-line bg-screen p-3"><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-sm font-medium capitalize text-ink">{value}</dd></div>
}

export default HealthOnboarding
