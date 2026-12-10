import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw, Settings2, Trash2, Waves } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type PostgresDateFilters, type PostgresWaterIntake } from '../../api/postgres'
import { useSettings } from '../../context/SettingsContext'
import { formatDateKey, getDateKeyInTimezone, getDateTimeBoundsInTimezone, getTimeKeyInTimezone, localDateTimeToIso, shiftDateKey } from '../../lib/date'
import { usePostgresHealthMutations, usePostgresWaterIntake } from '../../hooks/usePostgresHealthTracking'
import { computeWaterProgressSummary, validateCustomHigherWaterGoal, WATER_CUSTOM_SAFETY_MAX_ML } from '../../lib/waterGoalSummary'
import { Badge, Button, Card, Input } from '../ui'

interface WaterIntakePanelProps {
  bounds: Pick<PostgresDateFilters, 'startDate' | 'endDate'>
  minDate: string
  maxDate: string
  timezone: string
  today: string
  currentTime: string
  enabled: boolean
}

interface Draft {
  amountMl: string
  date: string
  time: string
  notes: string
}

function newDraft(date: string, currentTime: string): Draft {
  return { amountMl: '', date, time: currentTime, notes: '' }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The water record could not be saved. Please try again.'
}

function AnimatedWaterBottle({ percentage, consumedMl, goalMl }: {
  percentage: number | null
  consumedMl: number
  goalMl: number | null
}) {
  const fillPercent = percentage !== null ? Math.min(Math.max(percentage, 0), 100) : Math.min((consumedMl / 2000) * 100, 100)
  const fillY = 148 - (fillPercent / 100) * 114

  return (
    <div className="relative flex flex-col items-center justify-center rounded-tile border border-line bg-screen p-4">
      <style>{`
        @keyframes wellora-wave-shift {
          0% { transform: translateX(0px); }
          50% { transform: translateX(-18px); }
          100% { transform: translateX(0px); }
        }
      `}</style>
      <svg
        aria-label={goalMl ? `Water bottle filled to ${percentage?.toFixed(1)}% (${consumedMl} of ${goalMl} ml)` : `Water bottle showing ${consumedMl} ml consumed`}
        className="h-44 w-28"
        role="img"
        viewBox="0 0 110 170"
      >
        <defs>
          <clipPath id="wellora-bottle-clip">
            <rect x="23" y="34" width="64" height="114" rx="16" />
          </clipPath>
        </defs>
        {/* Bottle cap */}
        <rect x="39" y="12" width="32" height="14" rx="5" fill="var(--color-panel)" />
        <rect x="44" y="26" width="22" height="8" fill="var(--color-line)" />
        {/* Bottle body background */}
        <rect x="23" y="34" width="64" height="114" rx="16" fill="var(--color-surface)" stroke="var(--color-line)" strokeWidth="2.5" />
        {/* Animated water fill */}
        <g clipPath="url(#wellora-bottle-clip)">
          <g style={{ transform: `translateY(${fillY}px)`, transition: 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)' }}>
            <path
              d="M 0 6 Q 18 0, 36 6 T 72 6 T 108 6 T 144 6 L 144 130 L 0 130 Z"
              fill="var(--color-accent)"
              opacity="0.88"
              style={{ animation: 'wellora-wave-shift 3.2s ease-in-out infinite' }}
            />
            <path
              d="M -18 9 Q 0 3, 18 9 T 54 9 T 90 9 T 126 9 L 126 130 L -18 130 Z"
              fill="var(--color-accent-soft)"
              opacity="0.55"
              style={{ animation: 'wellora-wave-shift 4.4s ease-in-out infinite reverse' }}
            />
          </g>
        </g>
        {/* Bottle outline */}
        <rect x="23" y="34" width="64" height="114" rx="16" fill="none" stroke="var(--color-ink)" strokeOpacity="0.22" strokeWidth="2" />
      </svg>
      <p className="mt-2 text-lg font-semibold tabular-nums text-ink">
        {percentage !== null ? `${Number(percentage.toFixed(1))}%` : `${consumedMl.toLocaleString()} ml`}
      </p>
      <p className="text-[11px] text-muted">
        {goalMl ? `${consumedMl.toLocaleString()} / ${goalMl.toLocaleString()} ml` : 'No daily goal configured'}
      </p>
    </div>
  )
}

export function WaterIntakePanel({ minDate, maxDate, timezone, today, currentTime, enabled }: WaterIntakePanelProps) {
  const { settings, saveSettings, isSaving: isSavingGoal } = useSettings()
  const recommendedGoalMl = settings.goals.recommendedWaterGoalMl ?? null
  const isCustomized = Boolean(settings.goals.waterGoalCustomized)
  const goalMl = settings.goals.waterGoalMl ?? recommendedGoalMl ?? null
  const waterGoalGuidance = settings.goals.waterGoalGuidance ?? null
  const [selectedDay, setSelectedDay] = useState(today)
  const [goalInput, setGoalInput] = useState('')
  const [goalEditorOpen, setGoalEditorOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [draft, setDraft] = useState(() => newDraft(today, currentTime))
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const quickLogInFlightRef = useRef(false)

  const dayBounds = useMemo(() => getDateTimeBoundsInTimezone(selectedDay, timezone), [selectedDay, timezone])
  const weekStart = shiftDateKey(selectedDay, -6)
  const weekBounds = useMemo(
    () => ({ startDate: getDateTimeBoundsInTimezone(weekStart, timezone).startDate, endDate: dayBounds.endDate }),
    [weekStart, dayBounds.endDate, timezone],
  )

  const dayQuery = usePostgresWaterIntake({ ...dayBounds, page: 1, limit: 100, sort: 'desc' }, enabled)
  const weekQuery = usePostgresWaterIntake({ ...weekBounds, page: 1, limit: 100, sort: 'asc' }, enabled)
  const mutations = usePostgresHealthMutations()
  const rows = dayQuery.data?.waterLogs ?? []
  const consumedMl = dayQuery.data?.totalAmountMl ?? 0
  const {
    remainingMl,
    exceededMl,
    percentage,
    goalSourceLabel,
    differenceFromRecommendedMl,
  } = computeWaterProgressSummary({
    consumedMl,
    activeGoalMl: goalMl,
    recommendedGoalMl,
    isCustomized,
  })

  const weeklyChartData = useMemo(() => {
    const byDate = new Map<string, number>()
    for (const log of weekQuery.data?.waterLogs ?? []) {
      const key = getDateKeyInTimezone(new Date(log.loggedAt), timezone)
      byDate.set(key, (byDate.get(key) ?? 0) + log.amountMl)
    }
    return Array.from({ length: 7 }, (_, i) => {
      const date = shiftDateKey(weekStart, i)
      return {
        date,
        label: formatDateKey(date, { weekday: 'short' }, timezone),
        amountMl: Math.round(byDate.get(date) ?? 0),
      }
    })
  }, [weekQuery.data?.waterLogs, weekStart, timezone])

  function cancelEdit() {
    setEditorOpen(false)
    setEditingId(null)
    setDraft(newDraft(selectedDay, currentTime))
  }

  function edit(record: PostgresWaterIntake) {
    setEditingId(record.publicId)
    setDraft({
      amountMl: String(record.amountMl),
      date: getDateKeyInTimezone(new Date(record.loggedAt), timezone),
      time: getTimeKeyInTimezone(new Date(record.loggedAt), timezone),
      notes: record.notes ?? '',
    })
    setEditorOpen(true)
    setError('')
    setFeedback('')
  }

  async function quickLog(amountMl: number) {
    if (quickLogInFlightRef.current) return
    quickLogInFlightRef.current = true
    setError('')
    setFeedback('')
    try {
      await mutations.waterCreate.mutateAsync({
        amountMl,
        loggedAt: localDateTimeToIso(selectedDay, currentTime, timezone),
        notes: null,
      })
      setFeedback(`Added ${amountMl} ml to your water intake.`)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      quickLogInFlightRef.current = false
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setFeedback('')
    const amount = Number(draft.amountMl)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000) {
      setError('Enter a valid water amount between 1 ml and 10,000 ml.')
      return
    }
    try {
      const input = {
        amountMl: amount,
        loggedAt: localDateTimeToIso(draft.date, draft.time, timezone),
        notes: draft.notes.trim() || null,
      }
      if (editingId) {
        await mutations.waterUpdate.mutateAsync({ id: editingId, input })
        setFeedback('Water record updated.')
      } else {
        await mutations.waterCreate.mutateAsync(input)
        setFeedback('Water record saved.')
      }
      cancelEdit()
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  async function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validation = validateCustomHigherWaterGoal(goalInput, recommendedGoalMl)
    if (!validation.ok) {
      setError(validation.message)
      return
    }
    try {
      await saveSettings({
        ...settings,
        goals: {
          ...settings.goals,
          waterGoalMl: validation.valueMl,
          waterGoalCustomized: true,
        },
      })
      setGoalEditorOpen(false)
      setError('')
      setFeedback(`Custom daily hydration goal updated to ${validation.valueMl.toLocaleString()} ml.`)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  async function resetToRecommendedGoal() {
    if (recommendedGoalMl === null) return
    try {
      await saveSettings({
        ...settings,
        goals: {
          ...settings.goals,
          waterGoalMl: recommendedGoalMl,
          waterGoalCustomized: false,
        },
      })
      setGoalEditorOpen(false)
      setError('')
      setFeedback(`Daily hydration goal reset to the assessment-based recommendation (${recommendedGoalMl.toLocaleString()} ml).`)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  const busy = mutations.waterCreate.isPending || mutations.waterUpdate.isPending || mutations.waterDelete.isPending

  return (
    <Card className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-tile bg-accent-soft text-ink">
            <Waves aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold text-ink">Water intake</h3>
            <p className="mt-1 text-xs text-muted">
              {formatDateKey(selectedDay, { weekday: 'long', month: 'short', day: 'numeric' }, timezone)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            aria-label="Previous day"
            className="min-h-9 px-2.5 text-xs"
            icon={ChevronLeft}
            onClick={() => setSelectedDay((d) => shiftDateKey(d, -1))}
            variant="light"
          >
            Prev
          </Button>
          <input
            aria-label="Water intake date"
            className="min-h-9 rounded-tile border border-line bg-surface px-2.5 text-xs text-ink"
            type="date"
            value={selectedDay}
            onChange={(event) => {
              if (event.target.value) setSelectedDay(event.target.value)
            }}
          />
          <Button
            className="min-h-9 px-2.5 text-xs"
            onClick={() => setSelectedDay(today)}
            variant="light"
          >
            Today
          </Button>
          <Button
            aria-label="Next day"
            className="min-h-9 px-2.5 text-xs"
            icon={ChevronRight}
            onClick={() => setSelectedDay((d) => shiftDateKey(d, 1))}
            variant="light"
          >
            Next
          </Button>
        </div>
      </div>

      {feedback ? <p role="status" className="rounded-tile bg-accent-soft px-4 py-3 text-sm text-ink">{feedback}</p> : null}
      {error ? <p role="alert" className="rounded-tile border border-accent bg-screen px-4 py-3 text-sm text-ink">{error}</p> : null}

      <div className="grid gap-5 md:grid-cols-[200px_1fr] md:items-center">
        <AnimatedWaterBottle consumedMl={consumedMl} goalMl={goalMl} percentage={percentage} />

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">Consumed</p>
              <p className="mt-1 text-lg font-semibold text-ink">{consumedMl.toLocaleString()} ml</p>
            </div>
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">Recommended goal</p>
              <p className="mt-1 text-lg font-semibold text-ink">
                {recommendedGoalMl ? `${recommendedGoalMl.toLocaleString()} ml` : 'Complete assessment'}
              </p>
            </div>
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">Active daily goal</p>
              <p className="mt-1 text-lg font-semibold text-ink">{goalMl ? `${goalMl.toLocaleString()} ml` : 'Not set'}</p>
            </div>
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">{exceededMl > 0 ? 'Over goal' : 'Remaining'}</p>
              <p className="mt-1 text-lg font-semibold text-ink">
                {goalMl == null ? '—' : exceededMl > 0 ? `+${exceededMl.toLocaleString()} ml` : `${remainingMl?.toLocaleString()} ml`}
              </p>
            </div>
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">Progress</p>
              <p className="mt-1 text-lg font-semibold text-ink">{percentage !== null ? `${Number(percentage.toFixed(1))}%` : '—'}</p>
            </div>
            <div className="rounded-tile bg-screen p-3">
              <p className="text-[11px] text-muted">Goal source</p>
              <div className="mt-1.5">
                <Badge variant={goalSourceLabel === 'Custom' ? 'unplanned' : goalSourceLabel === 'Assessment-based' ? 'regular' : 'neutral'}>
                  {goalSourceLabel}
                </Badge>
              </div>
            </div>
          </div>

          {goalMl === null ? (
            <div className="rounded-tile border border-dashed border-line bg-screen p-3 text-xs text-muted">
              Complete your health assessment (including weight) so Wellora can calculate an estimated daily hydration goal.{' '}
              <Link className="font-semibold text-ink underline" to="/onboarding">Complete assessment</Link>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {[150, 250, 500].map((amount) => (
              <Button
                key={amount}
                className="min-h-10 px-3 text-xs"
                disabled={!enabled || busy}
                onClick={() => void quickLog(amount)}
                variant="dark"
              >
                + {amount} ml
              </Button>
            ))}
            <Button
              className="min-h-10 px-3 text-xs"
              disabled={!enabled || busy}
              icon={Plus}
              onClick={() => {
                setEditingId(null)
                setDraft(newDraft(selectedDay, currentTime))
                setEditorOpen(true)
                setError('')
                setFeedback('')
              }}
              variant="light"
            >
              Custom amount
            </Button>
            <Button
              className="min-h-10 px-3 text-xs"
              icon={Settings2}
              onClick={() => {
                const defaultCustom = goalMl ?? recommendedGoalMl ?? 2000
                setGoalInput(String(defaultCustom))
                setGoalEditorOpen((open) => !open)
                setError('')
              }}
              variant="sand"
            >
              Increase custom daily goal
            </Button>
          </div>

          {goalEditorOpen ? (
            <form className="space-y-3 rounded-tile border border-line bg-screen p-3.5" onSubmit={(event) => void saveGoal(event)}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted">
                  Recommended goal: <strong className="text-ink">{recommendedGoalMl ? `${recommendedGoalMl.toLocaleString()} ml` : 'Not set'}</strong>
                </span>
                <span className="text-muted">
                  Current active goal: <strong className="text-ink">{goalMl ? `${goalMl.toLocaleString()} ml` : 'Not set'}</strong>
                </span>
                {recommendedGoalMl !== null && Number.isFinite(Number(goalInput)) && Number(goalInput) >= recommendedGoalMl ? (
                  <Badge variant="neutral">
                    +{Math.round(Number(goalInput) - recommendedGoalMl).toLocaleString()} ml vs recommended
                  </Badge>
                ) : differenceFromRecommendedMl !== null && differenceFromRecommendedMl > 0 ? (
                  <Badge variant="neutral">+{differenceFromRecommendedMl.toLocaleString()} ml vs recommended</Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label="Custom higher daily goal (ml)"
                  max={String(WATER_CUSTOM_SAFETY_MAX_ML)}
                  min={String(recommendedGoalMl ?? 250)}
                  onChange={(event) => setGoalInput(event.target.value)}
                  required
                  step="50"
                  type="number"
                  value={goalInput}
                  variant="light"
                />
                <Button className="min-h-10 px-3 text-xs" disabled={isSavingGoal} type="submit" variant="dark">
                  {isSavingGoal ? 'Saving...' : 'Save custom goal'}
                </Button>
                {isCustomized && recommendedGoalMl !== null ? (
                  <Button
                    className="min-h-10 px-3 text-xs"
                    disabled={isSavingGoal}
                    icon={RotateCcw}
                    onClick={() => void resetToRecommendedGoal()}
                    type="button"
                    variant="light"
                  >
                    Reset to recommended
                  </Button>
                ) : null}
                <Button className="min-h-10 px-3 text-xs" disabled={isSavingGoal} onClick={() => setGoalEditorOpen(false)} type="button" variant="light">Cancel</Button>
              </div>
              <p className="text-[11px] leading-5 text-muted">
                Higher water intake is not always better. Users with medical fluid restrictions should follow their clinician’s instructions.
              </p>
            </form>
          ) : null}

          <p className="text-[11px] leading-5 text-muted">
            {waterGoalGuidance ?? 'Estimated daily hydration goal (not a medical prescription). Hydration needs vary with activity, climate, and individual health circumstances.'}
          </p>
        </div>
      </div>

      {editorOpen ? (
        <form className="rounded-tile border border-line bg-screen p-4" onSubmit={save}>
          <h4 className="mb-3 text-sm font-semibold text-ink">{editingId ? 'Edit water entry' : 'Add custom water entry'}</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input label="Amount (ml)" type="number" min="1" max="10000" step="1" required value={draft.amountMl} onChange={(event) => setDraft({ ...draft, amountMl: event.target.value })} variant="light" />
            <Input label="Date" type="date" min={minDate} max={maxDate} required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} variant="light" />
            <Input label="Time" type="time" required value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} variant="light" />
            <Input label="Notes · optional" maxLength={500} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} variant="light" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={busy} loading={mutations.waterCreate.isPending || mutations.waterUpdate.isPending} type="submit" variant="dark">{editingId ? 'Save changes' : 'Save water record'}</Button>
            <Button className="min-h-11" disabled={busy} onClick={cancelEdit} type="button" variant="light">Cancel</Button>
          </div>
        </form>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-semibold text-ink">Entries for {formatDateKey(selectedDay, { month: 'short', day: 'numeric' }, timezone)}</h4>
          {dayQuery.isLoading ? <p role="status" className="text-sm text-muted">Loading water records…</p> : null}
          {dayQuery.error ? <p role="alert" className="text-sm text-ink">{errorMessage(dayQuery.error)}</p> : null}
          {!dayQuery.isLoading && !dayQuery.error && rows.length === 0 ? (
            <p className="rounded-tile border border-dashed border-line bg-screen p-4 text-sm text-muted">
              No water entries recorded for this date yet.
            </p>
          ) : null}
          <ul className="space-y-2">
            {rows.map((record) => (
              <li key={record.publicId} className="flex flex-wrap items-center justify-between gap-3 rounded-tile border border-line p-3">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{record.amountMl.toLocaleString(undefined, { maximumFractionDigits: 2 })} ml</p>
                  <p className="mt-1 text-xs text-muted">
                    {new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: timezone }).format(new Date(record.loggedAt))}
                    {record.notes ? ` · ${record.notes}` : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button aria-label="Edit water record" className="grid size-9 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => edit(record)} type="button">
                    <Pencil aria-hidden="true" className="size-4" />
                  </button>
                  {deleteId === record.publicId ? (
                    <>
                      <Button className="min-h-9 px-2 text-xs" disabled={busy} onClick={async () => { setError(''); try { await mutations.waterDelete.mutateAsync(record.publicId); setDeleteId(null); setFeedback('Water record deleted.') } catch (cause) { setError(errorMessage(cause)) } }} variant="sand">Confirm</Button>
                      <Button className="min-h-9 px-2 text-xs" onClick={() => setDeleteId(null)} variant="light">Keep</Button>
                    </>
                  ) : (
                    <button aria-label="Delete water record" className="grid size-9 place-items-center rounded-full text-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setDeleteId(record.publicId)} type="button">
                      <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h4 className="mb-2 text-sm font-semibold text-ink">Last 7 days water intake</h4>
          <div aria-label="Weekly water intake chart" className="h-44 min-w-0 w-full rounded-tile bg-screen p-3" role="img">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyChartData} margin={{ top: 6, right: 6, bottom: 0, left: -16 }}>
                <CartesianGrid stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: 'var(--color-muted)', fontSize: 10 }} tickLine={false} axisLine={false} width={40} />
                <Tooltip
                  contentStyle={{ border: '1px solid var(--color-line)', borderRadius: 12, fontSize: 12 }}
                  formatter={(value) => [`${value} ml`, 'Water']}
                />
                <Bar dataKey="amountMl" fill="var(--color-accent)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 flex items-start gap-2 text-[11px] leading-5 text-muted">
            <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            Totals reflect only your saved entries for each date.
          </p>
        </div>
      </div>
    </Card>
  )
}
