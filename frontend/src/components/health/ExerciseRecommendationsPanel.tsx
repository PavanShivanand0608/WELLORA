import { useEffect, useState } from 'react'
import { CheckCircle2, Pause, Play, Sparkles, Square, X } from 'lucide-react'
import { useHealthAssessment } from '../../hooks/useHealthAssessment'
import { usePostgresHealthMutations } from '../../hooks/usePostgresHealthTracking'
import { localDateTimeToIso } from '../../lib/date'
import { buildExerciseRecommendations, type ExerciseRecommendation } from '../../lib/exerciseRecommendations'
import { Button, Card } from '../ui'
import { ExerciseAnimation } from './ExerciseAnimation'

interface ExerciseRecommendationsPanelProps {
  today: string
  currentTime: string
  timezone: string
  onCompleted?: (message: string) => void
  onError?: (message: string) => void
}

function formatCountdown(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function ExerciseRecommendationsPanel({
  today,
  currentTime,
  timezone,
  onCompleted,
  onError,
}: ExerciseRecommendationsPanelProps) {
  const assessmentQuery = useHealthAssessment()
  const mutations = usePostgresHealthMutations()
  const plan = buildExerciseRecommendations(assessmentQuery.data)

  const [activeSession, setActiveSession] = useState<{
    exercise: ExerciseRecommendation
    totalSeconds: number
    remainingSeconds: number
    paused: boolean
  } | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)

  useEffect(() => {
    if (!activeSession || activeSession.paused) return
    const timer = window.setInterval(() => {
      setActiveSession((current) => {
        if (!current || current.paused) return current
        if (current.remainingSeconds <= 1) {
          return { ...current, remainingSeconds: 0, paused: true }
        }
        return { ...current, remainingSeconds: current.remainingSeconds - 1 }
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeSession?.paused, activeSession !== null])

  async function saveCompletedExercise(exercise: ExerciseRecommendation, durationMin: number) {
    setSavingId(exercise.id)
    try {
      const ratio = durationMin / exercise.durationMin
      await mutations.exerciseCreate.mutateAsync({
        activityType: exercise.name,
        durationMin,
        caloriesBurned: Math.max(1, Math.round(exercise.estimatedCalories * ratio)),
        loggedAt: localDateTimeToIso(today, currentTime, timezone),
      })
      onCompleted?.(`Recorded "${exercise.name}" (${durationMin} min).`)
      setActiveSession(null)
    } catch (cause) {
      onError?.(cause instanceof Error ? cause.message : 'The exercise session could not be saved.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <Card className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-tile bg-accent-soft text-ink">
            <Sparkles aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold text-ink">Recommended exercises for you</h3>
            <p className="mt-1 text-xs text-muted">{plan.assessmentSummary}</p>
          </div>
        </div>
      </div>

      {plan.safetyNote ? (
        <p className="rounded-tile border border-accent/60 bg-accent-soft/50 p-3 text-xs leading-5 text-ink">
          {plan.safetyNote}
        </p>
      ) : null}

      {activeSession ? (
        <section
          aria-label="Active exercise session"
          className="space-y-4 rounded-tile border-2 border-accent bg-screen p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <ExerciseAnimation kind={activeSession.exercise.animation} paused={activeSession.paused} size="md" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Active session</p>
                <h4 className="mt-1 text-lg font-semibold text-ink">{activeSession.exercise.name}</h4>
                <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">
                  {formatCountdown(activeSession.remainingSeconds)}
                </p>
                <p className="text-xs text-muted">
                  {activeSession.remainingSeconds === 0
                    ? 'Timer complete! Click Finish to save your session.'
                    : activeSession.paused
                      ? 'Paused'
                      : 'In progress'}
                </p>
              </div>
            </div>
            <button
              aria-label="Cancel exercise session"
              className="grid size-9 place-items-center rounded-full text-muted hover:bg-cream"
              onClick={() => setActiveSession(null)}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div className="rounded-lg bg-surface p-3 text-xs">
            <p className="font-semibold text-ink">Instructions</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-muted">
              {activeSession.exercise.instructions.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="mt-2 text-[11px] text-muted">Safety: {activeSession.exercise.safetyTip}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-10 px-3 text-xs"
              icon={activeSession.paused ? Play : Pause}
              onClick={() => setActiveSession((curr) => (curr ? { ...curr, paused: !curr.paused } : null))}
              variant="light"
            >
              {activeSession.paused ? 'Resume' : 'Pause'}
            </Button>
            <Button
              className="min-h-10 px-3 text-xs"
              disabled={savingId === activeSession.exercise.id}
              icon={CheckCircle2}
              loading={savingId === activeSession.exercise.id}
              onClick={() => {
                const elapsedMin = Math.max(
                  1,
                  Math.round((activeSession.totalSeconds - activeSession.remainingSeconds) / 60) || activeSession.exercise.durationMin,
                )
                void saveCompletedExercise(activeSession.exercise, elapsedMin)
              }}
              variant="dark"
            >
              Finish &amp; save
            </Button>
            <Button
              className="min-h-10 px-3 text-xs"
              disabled={savingId === activeSession.exercise.id}
              icon={Square}
              onClick={() => setActiveSession(null)}
              variant="sand"
            >
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {plan.recommendations.map((exercise) => (
          <article key={exercise.id} className="flex flex-col justify-between gap-3 rounded-tile border border-line bg-screen p-4">
            <div className="flex items-start gap-3.5">
              <ExerciseAnimation kind={exercise.animation} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-cream px-2 py-0.5 text-[10px] font-semibold text-muted">
                    {exercise.category}
                  </span>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
                    {exercise.intensity}
                  </span>
                </div>
                <h4 className="mt-1 text-base font-semibold text-ink">{exercise.name}</h4>
                <p className="mt-1 text-xs text-muted">
                  Duration: <strong className="text-ink">{exercise.durationMin} min</strong> · Frequency: <strong className="text-ink">{exercise.frequency}</strong>
                </p>
                <p className="mt-1 text-xs leading-5 text-muted">{exercise.benefit}</p>
              </div>
            </div>

            <details className="rounded-lg border border-line bg-surface p-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-ink">Instructions &amp; safety tips</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted">
                {exercise.instructions.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <p className="mt-2 text-[11px] text-muted">Safety tip: {exercise.safetyTip}</p>
            </details>

            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-9 px-3 text-xs"
                icon={Play}
                onClick={() =>
                  setActiveSession({
                    exercise,
                    totalSeconds: exercise.durationMin * 60,
                    remainingSeconds: exercise.durationMin * 60,
                    paused: false,
                  })
                }
                variant="dark"
              >
                Start exercise
              </Button>
              <Button
                className="min-h-9 px-3 text-xs"
                disabled={savingId === exercise.id}
                icon={CheckCircle2}
                loading={savingId === exercise.id}
                onClick={() => void saveCompletedExercise(exercise, exercise.durationMin)}
                variant="light"
              >
                Mark as completed
              </Button>
            </div>
          </article>
        ))}
      </div>
    </Card>
  )
}
