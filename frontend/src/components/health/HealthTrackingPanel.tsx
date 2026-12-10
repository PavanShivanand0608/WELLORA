import { useMemo, useState, type FormEvent } from 'react'
import { Activity, Check, Clock3, Pencil, Plus, Ruler, Trash2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  type PostgresBodyMetric,
  type PostgresExerciseLog,
  type PostgresNutrientAlert,
} from '../../api/postgres'
import { useSettings } from '../../context/SettingsContext'
import { useHealthAssessment } from '../../hooks/useHealthAssessment'
import { formatDateKey, getDateKeyInTimezone, getDateTimeBoundsInTimezone, getTimeKeyInTimezone, localDateTimeToIso, shiftDateKey } from '../../lib/date'
import { usePostgresBodyMetrics, usePostgresExerciseLogs, usePostgresHealthMutations, usePostgresNutrientAlerts } from '../../hooks/usePostgresHealthTracking'
import { Button, Card, Input } from '../ui'
import { ExerciseRecommendationsPanel } from './ExerciseRecommendationsPanel'
import { WaterIntakePanel } from './WaterIntakePanel'

const fieldClass = 'min-w-0'

function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'The change could not be saved. Please try again.'
}

function localTime(value: string, timezone: string) {
  return getTimeKeyInTimezone(new Date(value), timezone)
}

function AlertCard({ alert, onStatus }: { alert: PostgresNutrientAlert; onStatus: (id: string, status: 'ACKNOWLEDGED' | 'RESOLVED') => void }) {
  return (
    <article className="rounded-tile border border-line bg-screen p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink">{alert.nutrient}</span>
          <span className="text-xs text-muted">{alert.windowDays}-day comparison</span>
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{alert.status.toLowerCase()}</span>
      </div>
      <p className="mt-3 text-sm font-semibold text-ink">{alert.averageValue} vs {alert.targetValue} recorded</p>
      <p className="mt-1 text-xs leading-5 text-muted">{alert.explanation}</p>
      <p className="mt-2 text-[11px] text-muted">
        {alert.calculatedFor ? `Five-day window ending ${alert.calculatedFor} UTC` : 'Historical alert · exact window date unavailable'}
        {' · first recorded '}{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(alert.createdAt))}
      </p>
      {alert.status === 'ACTIVE' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button className="min-h-10 px-3 text-xs" icon={Check} onClick={() => onStatus(alert.alertId, 'ACKNOWLEDGED')} variant="light">Mark reviewed</Button>
          <Button className="min-h-10 px-3 text-xs" onClick={() => onStatus(alert.alertId, 'RESOLVED')} variant="sand">Resolve</Button>
        </div>
      ) : null}
    </article>
  )
}

export function NutrientAlertsPanel() {
  const { settings } = useSettings()
  const timezone = settings.applicationPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const [mountedAt] = useState(() => new Date())
  const [status, setStatus] = useState<'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED' | ''>('ACTIVE')
  const [nutrient, setNutrient] = useState<PostgresNutrientAlert['nutrient'] | ''>('')
  const endKey = getDateKeyInTimezone(mountedAt, timezone)
  const startKey = shiftDateKey(endKey, -89)
  const query = usePostgresNutrientAlerts({
    ...getDateTimeBoundsInTimezone(startKey, timezone),
    endDate: getDateTimeBoundsInTimezone(endKey, timezone).endDate,
    ...(status ? { status } : {}),
    ...(nutrient ? { nutrient } : {}),
    page: 1, limit: 50, sort: 'desc',
  })
  const { alertStatus } = usePostgresHealthMutations()

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink">Nutrient alerts</h2>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted">5-day averages compared against your daily nutrition goals.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="grid gap-1 text-[11px] font-medium text-muted">Status
            <select aria-label="Filter nutrient alerts by status" className="min-h-10 rounded-tile border border-line bg-surface px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="ACTIVE">Unreviewed</option><option value="ACKNOWLEDGED">Reviewed</option><option value="RESOLVED">Resolved</option><option value="">All statuses</option>
            </select>
          </label>
          <label className="grid gap-1 text-[11px] font-medium text-muted">Nutrient
            <select aria-label="Filter nutrient alerts by nutrient" className="min-h-10 rounded-tile border border-line bg-surface px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={nutrient} onChange={(event) => setNutrient(event.target.value as typeof nutrient)}>
              <option value="">All nutrients</option><option value="CALORIES">Calories</option><option value="PROTEIN">Protein</option><option value="CARBS">Carbohydrates</option><option value="FAT">Fat</option><option value="FIBER">Fibre</option>
            </select>
          </label>
        </div>
      </div>
      {query.isLoading ? <p role="status" className="mt-5 text-sm text-muted">Loading alerts…</p> : null}
      {query.error ? <p role="alert" className="mt-4 rounded-tile bg-accent-soft p-3 text-sm text-ink">{describeError(query.error)}</p> : null}
      {alertStatus.error ? <p role="alert" className="mt-3 text-sm text-ink">{describeError(alertStatus.error)}</p> : null}
      {!query.isLoading && !query.error && query.data?.alerts.length === 0 ? <p className="mt-5 rounded-tile border border-dashed border-line bg-screen p-5 text-sm text-muted">No nutrient alerts in the last 90 days.</p> : null}
      <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
        {query.data?.alerts.map((alert) => <AlertCard key={alert.alertId} alert={alert} onStatus={(id, next) => alertStatus.mutate({ id, status: next })} />)}
      </div>
    </Card>
  )
}

interface ExerciseDraft {
  activityType: string
  durationMin: string
  caloriesBurned: string
  date: string
  time: string
}

interface MetricDraft {
  weightKg: string
  heightCm: string
  bodyFatPct: string
  waistCm: string
  date: string
  time: string
}

function initialExercise(date: string, time: string): ExerciseDraft { return { activityType: '', durationMin: '', caloriesBurned: '', date, time } }
function initialMetric(date: string, time: string, heightCm?: number | null): MetricDraft { return { weightKg: '', heightCm: heightCm == null ? '' : String(heightCm), bodyFatPct: '', waistCm: '', date, time } }

function ExerciseEditor({ draft, setDraft, editing, pending, onCancel }: {
  draft: ExerciseDraft
  setDraft: (draft: ExerciseDraft) => void
  editing: boolean
  pending: boolean
  onCancel: () => void
}) {
  return (
    <div className="mt-4 rounded-tile bg-screen p-4">
      <h3 className="mb-3 text-sm font-semibold text-ink">{editing ? 'Edit activity record' : 'Add activity record'}</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Input className={fieldClass} label="Activity type" placeholder="Walking, cycling…" required maxLength={80} value={draft.activityType} onChange={(event) => setDraft({ ...draft, activityType: event.target.value })} variant="light" />
        <Input className={fieldClass} label="Duration (minutes)" type="number" min="0.1" max="1440" step="0.1" required value={draft.durationMin} onChange={(event) => setDraft({ ...draft, durationMin: event.target.value })} variant="light" />
        <Input className={fieldClass} label="Calories burned, as recorded" type="number" min="0" max="100000" step="0.1" required value={draft.caloriesBurned} onChange={(event) => setDraft({ ...draft, caloriesBurned: event.target.value })} variant="light" />
        <Input className={fieldClass} label="Activity date" type="date" required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} variant="light" />
        <Input className={fieldClass} label="Activity time" type="time" required value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} variant="light" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2"><Button className="min-h-11" disabled={pending} loading={pending} type="submit" variant="dark">{editing ? 'Save activity' : 'Add activity'}</Button>{editing ? <Button className="min-h-11" onClick={onCancel} variant="light">Cancel edit</Button> : null}</div>
    </div>
  )
}

function MetricEditor({ draft, setDraft, editing, pending, onCancel }: {
  draft: MetricDraft
  setDraft: (draft: MetricDraft) => void
  editing: boolean
  pending: boolean
  onCancel: () => void
}) {
  return (
    <div className="mt-4 rounded-tile bg-screen p-4">
      <h3 className="mb-3 text-sm font-semibold text-ink">{editing ? 'Edit measurement' : 'Record a measurement'}</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Input label="Weight (kg)" type="number" min="0.1" max="1000" step="0.01" required value={draft.weightKg} onChange={(event) => setDraft({ ...draft, weightKg: event.target.value })} variant="light" />
        <Input label="Height at measurement time (cm) · optional" type="number" min="50" max="250" step="0.1" value={draft.heightCm} onChange={(event) => setDraft({ ...draft, heightCm: event.target.value })} variant="light" />
        <Input label="Body fat (%) · optional" type="number" min="0" max="100" step="0.1" value={draft.bodyFatPct} onChange={(event) => setDraft({ ...draft, bodyFatPct: event.target.value })} variant="light" />
        <Input label="Waist (cm) · optional" type="number" min="0.1" max="1000" step="0.1" value={draft.waistCm} onChange={(event) => setDraft({ ...draft, waistCm: event.target.value })} variant="light" />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Date" type="date" required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} variant="light" />
          <Input label="Time" type="time" required value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} variant="light" />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2"><Button className="min-h-11" disabled={pending} loading={pending} type="submit" variant="dark">{editing ? 'Save measurement' : 'Save measurement'}</Button>{editing ? <Button className="min-h-11" onClick={onCancel} variant="light">Cancel edit</Button> : null}</div>
    </div>
  )
}

export function HealthTrackingPanel() {
  const { settings } = useSettings()
  const timezone = settings.applicationPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const [mountedAt] = useState(() => new Date())
  const today = getDateKeyInTimezone(mountedAt, timezone)
  const currentTime = getTimeKeyInTimezone(mountedAt, timezone)
  const [days, setDays] = useState<7 | 30 | 90 | 180 | 'CUSTOM'>(30)
  const [exerciseEditorOpen, setExerciseEditorOpen] = useState(false)
  const [metricEditorOpen, setMetricEditorOpen] = useState(false)
  const [editingExercise, setEditingExercise] = useState<string | null>(null)
  const [editingMetric, setEditingMetric] = useState<string | null>(null)
  const [deleteExerciseId, setDeleteExerciseId] = useState<string | null>(null)
  const [deleteMetricId, setDeleteMetricId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [customStartDate, setCustomStartDate] = useState(() => shiftDateKey(today, -29))
  const [customEndDate, setCustomEndDate] = useState(today)
  const [exerciseDraft, setExerciseDraft] = useState(() => initialExercise(today, currentTime))
  const [metricDraft, setMetricDraft] = useState(() => initialMetric(today, currentTime, settings.profile.heightCm))
  const assessmentQuery = useHealthAssessment()
  const fallbackStartDay = shiftDateKey(today, -29)
  const startDay = days === 'CUSTOM' ? (customStartDate || fallbackStartDay) : shiftDateKey(today, 1 - days)
  const endDay = days === 'CUSTOM' ? (customEndDate || today) : today
  const customSpanDays = (Date.parse(`${endDay}T00:00:00.000Z`) - Date.parse(`${startDay}T00:00:00.000Z`)) / 86_400_000 + 1
  const historyRangeValid = days !== 'CUSTOM' || Boolean(customStartDate && customEndDate && customStartDate <= customEndDate && customSpanDays <= 366)
  const bounds = useMemo(() => ({
    startDate: getDateTimeBoundsInTimezone(startDay, timezone).startDate,
    endDate: getDateTimeBoundsInTimezone(endDay, timezone).endDate,
  }), [startDay, endDay, timezone])
  const exerciseQuery = usePostgresExerciseLogs({ ...bounds, page: 1, limit: 100, sort: 'desc' }, historyRangeValid)
  const metricQuery = usePostgresBodyMetrics({ ...bounds, page: 1, limit: 100, sort: 'asc' }, historyRangeValid)
  const mutations = usePostgresHealthMutations()
  const exercises = exerciseQuery.data?.rows ?? []
  const metrics = metricQuery.data?.rows ?? []
  const totalMinutes = exercises.reduce((sum, record) => sum + record.durationMin, 0)
  const todayMinutes = exercises
    .filter((record) => getDateKeyInTimezone(new Date(record.loggedAt), timezone) === today)
    .reduce((sum, record) => sum + record.durationMin, 0)
  const exerciseChart = useMemo(() => {
    const byDate = new Map<string, number>()
    for (const record of exercises) {
      const dateKey = getDateKeyInTimezone(new Date(record.loggedAt), timezone)
      byDate.set(dateKey, (byDate.get(dateKey) ?? 0) + record.durationMin)
    }
    return Array.from(byDate.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateKey, minutes]) => ({
        dateLabel: formatDateKey(dateKey, { month: 'short', day: 'numeric' }, timezone),
        minutes,
      }))
  }, [exercises, timezone])
  const metricChart = metrics.map((metric) => ({ ...metric, bmi: metric.heightCm ? Number((metric.weightKg / ((metric.heightCm / 100) ** 2)).toFixed(1)) : null, dateLabel: formatDateKey(getDateKeyInTimezone(new Date(metric.recordedAt), timezone), { month: 'short', day: 'numeric' }, timezone) }))
  const bmiMetrics = metricChart.filter((metric) => metric.bmi !== null)
  const latestMetric = metrics.at(-1)
  const latestBmi = latestMetric?.heightCm ? Number((latestMetric.weightKg / ((latestMetric.heightCm / 100) ** 2)).toFixed(1)) : null
  const targetWeightKg = assessmentQuery.data?.assessment.targetWeightKg ?? null

  const clearExerciseForm = () => { setEditingExercise(null); setExerciseDraft(initialExercise(today, currentTime)); setExerciseEditorOpen(false) }
  const clearMetricForm = () => { setEditingMetric(null); setMetricDraft(initialMetric(today, currentTime, settings.profile.heightCm)); setMetricEditorOpen(false) }

  async function saveExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setFeedback('')
    try {
      const input = { activityType: exerciseDraft.activityType.trim(), durationMin: Number(exerciseDraft.durationMin), caloriesBurned: Number(exerciseDraft.caloriesBurned), loggedAt: localDateTimeToIso(exerciseDraft.date, exerciseDraft.time, timezone) }
      if (editingExercise) await mutations.exerciseUpdate.mutateAsync({ id: editingExercise, input })
      else await mutations.exerciseCreate.mutateAsync(input)
      setFeedback(editingExercise ? 'Activity record updated.' : 'Activity record saved.')
      clearExerciseForm()
    } catch (cause) { setError(describeError(cause)) }
  }

  async function saveMetric(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setFeedback('')
    try {
      const input = {
        weightKg: Number(metricDraft.weightKg),
        heightCm: metricDraft.heightCm !== '' ? Number(metricDraft.heightCm) : null,
        ...(metricDraft.bodyFatPct !== '' ? { bodyFatPct: Number(metricDraft.bodyFatPct) } : { bodyFatPct: null }),
        ...(metricDraft.waistCm !== '' ? { waistCm: Number(metricDraft.waistCm) } : { waistCm: null }),
        recordedAt: localDateTimeToIso(metricDraft.date, metricDraft.time, timezone),
      }
      if (editingMetric) await mutations.metricUpdate.mutateAsync({ id: editingMetric, input })
      else await mutations.metricCreate.mutateAsync(input)
      setFeedback(editingMetric ? 'Measurement updated.' : 'Measurement saved.')
      clearMetricForm()
    } catch (cause) { setError(describeError(cause)) }
  }

  const editExercise = (record: PostgresExerciseLog) => {
    setEditingExercise(record.exerciseId); setExerciseEditorOpen(true)
    setExerciseDraft({ activityType: record.activityType, durationMin: String(record.durationMin), caloriesBurned: String(record.caloriesBurned), date: getDateKeyInTimezone(new Date(record.loggedAt), timezone), time: localTime(record.loggedAt, timezone) })
  }
  const editMetric = (record: PostgresBodyMetric) => {
    setEditingMetric(record.metricId); setMetricEditorOpen(true)
    setMetricDraft({ weightKg: String(record.weightKg), heightCm: record.heightCm == null ? '' : String(record.heightCm), bodyFatPct: record.bodyFatPct == null ? '' : String(record.bodyFatPct), waistCm: record.waistCm == null ? '' : String(record.waistCm), date: getDateKeyInTimezone(new Date(record.recordedAt), timezone), time: localTime(record.recordedAt, timezone) })
  }

  return (
    <section aria-labelledby="health-tracking-title" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="health-tracking-title" className="text-xl font-semibold tracking-tight text-ink">Activity &amp; body progress</h2></div>
        <label className="grid gap-1 text-[11px] font-medium text-muted">Date range
          <select aria-label="Health history date range" className="min-h-10 rounded-tile border border-line bg-surface px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={days} onChange={(event) => setDays(event.target.value === 'CUSTOM' ? 'CUSTOM' : Number(event.target.value) as 7 | 30 | 90 | 180)}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 6 months</option><option value="CUSTOM">Custom dates</option></select>
        </label>
        {days === 'CUSTOM' ? <div className="flex flex-wrap gap-2">
          <label className="grid gap-1 text-[11px] font-medium text-muted">From<input aria-label="Health history start date" className="min-h-10 rounded-tile border border-line bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" type="date" value={customStartDate} onChange={(event) => setCustomStartDate(event.target.value)} /></label>
          <label className="grid gap-1 text-[11px] font-medium text-muted">Through<input aria-label="Health history end date" className="min-h-10 rounded-tile border border-line bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" type="date" value={customEndDate} onChange={(event) => setCustomEndDate(event.target.value)} /></label>
        </div> : null}
      </div>
      {days === 'CUSTOM' && !historyRangeValid ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-3 text-sm text-ink">Choose a valid range of at most 366 days. The end date must not precede the start date.</p> : null}
      {feedback ? <p role="status" className="rounded-tile bg-accent-soft px-4 py-3 text-sm text-ink">{feedback}</p> : null}
      {error ? <p role="alert" className="rounded-tile border border-accent bg-screen px-4 py-3 text-sm text-ink">{error}</p> : null}
      <ExerciseRecommendationsPanel
        currentTime={currentTime}
        onCompleted={(msg) => { setError(''); setFeedback(msg) }}
        onError={(msg) => { setFeedback(''); setError(msg) }}
        timezone={timezone}
        today={today}
      />
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <Card className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-tile bg-accent-soft text-ink"><Activity aria-hidden="true" className="size-5" /></span><div><h3 className="font-semibold text-ink">Exercise log</h3><p className="mt-1 text-xs text-muted">{exercises.length} records · {totalMinutes.toLocaleString()} min in range · {todayMinutes.toLocaleString()} min today</p></div></div><div className="flex flex-wrap gap-2">
          {[{label:'Walk 30 min',activity:'Walking',duration:'30',calories:'150'},{label:'Cycle 30 min',activity:'Cycling',duration:'30',calories:'250'},{label:'Strength 45 min',activity:'Strength training',duration:'45',calories:'200'}].map((preset) => (
            <Button key={preset.label} className="min-h-10 px-3 text-xs" onClick={() => { setEditingExercise(null); setExerciseDraft({ activityType: preset.activity, durationMin: preset.duration, caloriesBurned: preset.calories, date: today, time: currentTime }); setExerciseEditorOpen(true) }} variant="light">{preset.label}</Button>
          ))}
          <Button className="min-h-10 px-3 text-xs" icon={Plus} onClick={() => { setEditingExercise(null); setExerciseDraft(initialExercise(today, currentTime)); setExerciseEditorOpen(true) }} variant="light">Custom</Button>
        </div></div>
          {exerciseQuery.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading activity records…</p> : null}
          {exerciseQuery.error ? <p role="alert" className="mt-4 text-sm text-ink">{describeError(exerciseQuery.error)}</p> : null}
          {!exerciseQuery.isLoading && !exerciseQuery.error && exercises.length === 0 ? <p className="mt-4 rounded-tile border border-dashed border-line bg-screen p-4 text-sm text-muted">No exercise records in this window. Add an activity using values from your own tracker or notes.</p> : null}
          {!exerciseQuery.isLoading && !exerciseQuery.error && exerciseChart.length > 0 ? (
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium text-muted">Exercise minutes</p>
              <div aria-label="Exercise minutes chart" className="h-40 min-w-0 w-full" role="img">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={exerciseChart} margin={{ top: 6, right: 8, bottom: 0, left: -20 }}>
                    <CartesianGrid stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="dateLabel" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} width={38} />
                    <Tooltip contentStyle={{ border: '1px solid var(--color-line)', borderRadius: 12, fontSize: 12 }} formatter={(value) => [`${value} min`, 'Exercise']} />
                    <Bar dataKey="minutes" fill="var(--color-accent)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
          <ul className="mt-4 space-y-2">{exercises.map((record) => <li key={record.exerciseId} className="flex flex-wrap items-center justify-between gap-3 rounded-tile border border-line p-3"><div className="min-w-0"><p className="font-medium text-ink">{record.activityType}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><Clock3 aria-hidden="true" className="size-3.5" />{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(new Date(record.loggedAt))}<span>· {record.durationMin} min</span><span>· {record.caloriesBurned} recorded kcal</span></p></div><div className="flex gap-1"><button aria-label={`Edit ${record.activityType}`} className="grid size-10 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => editExercise(record)}><Pencil aria-hidden="true" className="size-4" /></button>{deleteExerciseId === record.exerciseId ? <><Button className="min-h-9 px-2 text-xs" disabled={mutations.exerciseDelete.isPending} onClick={async () => { try { await mutations.exerciseDelete.mutateAsync(record.exerciseId); setDeleteExerciseId(null); setFeedback('Activity record deleted.') } catch (cause) { setError(describeError(cause)) } }} variant="sand">Confirm delete</Button><Button className="min-h-9 px-2 text-xs" onClick={() => setDeleteExerciseId(null)} variant="light">Keep</Button></> : <button aria-label={`Delete ${record.activityType}`} className="grid size-10 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setDeleteExerciseId(record.exerciseId)}><Trash2 aria-hidden="true" className="size-4" /></button>}</div></li>)}</ul>
          {exerciseEditorOpen ? <form onSubmit={saveExercise}><ExerciseEditor draft={exerciseDraft} setDraft={setExerciseDraft} editing={Boolean(editingExercise)} pending={mutations.exerciseCreate.isPending || mutations.exerciseUpdate.isPending} onCancel={clearExerciseForm} /></form> : null}
        </Card>

        <Card className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-tile bg-cream text-ink"><Ruler aria-hidden="true" className="size-5" /></span><div><h3 className="font-semibold text-ink">Your weight &amp; BMI progress</h3></div></div><Button className="min-h-10 px-3 text-xs" icon={Plus} onClick={() => { setEditingMetric(null); setMetricDraft(initialMetric(today, currentTime, settings.profile.heightCm)); setMetricEditorOpen(true) }} variant="light">Add measurement</Button></div>
          {metricQuery.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading measurements…</p> : null}
          {metricQuery.error ? <p role="alert" className="mt-4 text-sm text-ink">{describeError(metricQuery.error)}</p> : null}
          {latestMetric ? <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3"><div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Latest weight</p><p className="mt-1 font-semibold text-ink">{latestMetric.weightKg} kg</p></div><div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Latest BMI</p><p className="mt-1 font-semibold text-ink">{latestBmi === null ? '—' : latestBmi}</p></div><div className="rounded-tile bg-screen p-3"><p className="text-xs text-muted">Target weight</p><p className="mt-1 font-semibold text-ink">{targetWeightKg == null ? 'Not set' : `${targetWeightKg} kg`}</p></div></div> : null}
          {!metricQuery.data?.complete ? <p className="mt-3 text-xs text-muted">Showing the most recent 1,000 measurements in this range.</p> : null}
          {!metricQuery.isLoading && !metricQuery.error && metrics.length > 0 ? <div className="mt-4"><p className="mb-2 text-xs font-medium text-muted">Weight (kg)</p><div role="img" aria-label="Your weight progress in kg" className="h-48 min-w-0 w-full"><ResponsiveContainer width="100%" height="100%"><LineChart data={metricChart} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}><CartesianGrid stroke="var(--color-line)" vertical={false} /><XAxis dataKey="dateLabel" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} /><YAxis domain={['auto', 'auto']} tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} width={38} /><Tooltip contentStyle={{ border: '1px solid var(--color-line)', borderRadius: 12, boxShadow: 'var(--shadow-soft)', fontFamily: 'inherit', fontSize: 12 }} formatter={(value) => [`${value} kg`, 'Weight']} /><Line type="monotone" dataKey="weightKg" name="Weight" stroke="var(--color-accent)" strokeWidth={3} dot={{ r: 4, fill: 'var(--color-accent)', stroke: 'var(--color-surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} /></LineChart></ResponsiveContainer></div></div> : null}
          {!metricQuery.isLoading && !metricQuery.error && metrics.length === 0 ? <p className="mt-4 rounded-tile border border-dashed border-line bg-screen p-4 text-sm text-muted">No measurements recorded in this date range.</p> : null}
          {!metricQuery.isLoading && !metricQuery.error && metrics.length > 0 ? <>
            {bmiMetrics.length > 0 ? <div className="mt-5 border-t border-line pt-4"><h4 className="text-sm font-semibold text-ink">BMI trend</h4><div role="img" aria-label="BMI progress chart" className="mt-3 h-44 min-w-0 w-full"><ResponsiveContainer width="100%" height="100%"><LineChart data={bmiMetrics} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}><CartesianGrid stroke="var(--color-line)" vertical={false} /><XAxis dataKey="dateLabel" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} /><YAxis domain={['auto', 'auto']} tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} width={38} /><Tooltip contentStyle={{ border: '1px solid var(--color-line)', borderRadius: 12, boxShadow: 'var(--shadow-soft)', fontFamily: 'inherit', fontSize: 12 }} formatter={(value) => [`${value}`, 'BMI']} /><Line type="monotone" dataKey="bmi" name="BMI" stroke="var(--color-panel)" strokeWidth={2.5} dot={{ r: 3, fill: 'var(--color-panel)' }} /></LineChart></ResponsiveContainer></div></div> : null}
          </> : null}
          <ul className="mt-3 space-y-2">{metrics.slice().reverse().map((record) => <li key={record.metricId} className="flex flex-wrap items-center justify-between gap-3 rounded-tile border border-line p-3"><div className="min-w-0"><p className="font-medium text-ink">{record.weightKg} kg <span className="font-normal text-muted">· {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: timezone }).format(new Date(record.recordedAt))}</span></p><p className="mt-1 text-xs text-muted">{record.bodyFatPct == null ? 'Body fat not recorded' : `${record.bodyFatPct}% body fat`} · {record.waistCm == null ? 'Waist not recorded' : `${record.waistCm} cm waist`}</p></div><div className="flex gap-1"><button aria-label="Edit body measurement" className="grid size-10 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => editMetric(record)}><Pencil aria-hidden="true" className="size-4" /></button>{deleteMetricId === record.metricId ? <><Button className="min-h-9 px-2 text-xs" disabled={mutations.metricDelete.isPending} onClick={async () => { try { await mutations.metricDelete.mutateAsync(record.metricId); setDeleteMetricId(null); setFeedback('Body measurement deleted.') } catch (cause) { setError(describeError(cause)) } }} variant="sand">Confirm delete</Button><Button className="min-h-9 px-2 text-xs" onClick={() => setDeleteMetricId(null)} variant="light">Keep</Button></> : <button aria-label="Delete body measurement" className="grid size-10 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setDeleteMetricId(record.metricId)}><Trash2 aria-hidden="true" className="size-4" /></button>}</div></li>)}</ul>
          {metricEditorOpen ? <form onSubmit={saveMetric}><MetricEditor draft={metricDraft} setDraft={setMetricDraft} editing={Boolean(editingMetric)} pending={mutations.metricCreate.isPending || mutations.metricUpdate.isPending} onCancel={clearMetricForm} /></form> : null}
        </Card>
      </div>
      <WaterIntakePanel bounds={bounds} minDate={startDay} maxDate={endDay} timezone={timezone} today={today} currentTime={currentTime} enabled={historyRangeValid} />
    </section>
  )
}
