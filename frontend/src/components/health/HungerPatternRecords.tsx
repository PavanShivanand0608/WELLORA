import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { type PostgresHungerPattern } from '../../api/postgres'
import { usePostgresHealthMutations, usePostgresHungerPatterns } from '../../hooks/usePostgresHealthTracking'
import { Button, Card, Input } from '../ui'

interface Draft {
  weekStart: string
  patternType: string
  description: string
  evidenceCount: string
  confidence: string
  keyNutrientGap: string
}

const emptyDraft = (weekStart: string): Draft => ({ weekStart, patternType: 'Physical hunger', description: '', evidenceCount: '1', confidence: '0.5', keyNutrientGap: '' })
const cuePresets = ['Physical hunger', 'Stress', 'Boredom', 'Habit', 'Social situation', 'Food cravings', 'Late meal gap', 'Other']
const hungerScaleLabels: Record<number, string> = {
  1: '1 — Not hungry',
  2: '2 — Very mild hunger',
  3: '3 — Mild hunger',
  4: '4 — Starting to feel hungry',
  5: '5 — Moderately hungry',
  6: '6 — Hungry',
  7: '7 — Very hungry',
  8: '8 — Strong hunger',
  9: '9 — Intense hunger',
  10: '10 — Extremely hungry',
}
const readableError = (error: unknown) => error instanceof Error ? error.message : 'The pattern record could not be saved.'
const weekDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })

function formatWeekStart(weekStart: string): string {
  const date = new Date(`${weekStart}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : weekDateFormatter.format(date)
}

export function HungerPatternRecords({ startDate, endDate }: { startDate: string; endDate: string }) {
  const query = usePostgresHungerPatterns({ startDate, endDate, page: 1, limit: 100, sort: 'desc' })
  const mutations = usePostgresHealthMutations()
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [draft, setDraft] = useState(() => emptyDraft(startDate))
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const records = query.data?.patterns ?? []

  function startEdit(record: PostgresHungerPattern) {
    setEditingId(record.patternId)
    setDraft({
      weekStart: record.weekStart,
      patternType: record.patternType,
      description: record.description,
      evidenceCount: String(record.evidenceCount),
      confidence: String(record.confidence),
      keyNutrientGap: record.keyNutrientGap ?? '',
    })
    setOpen(true)
  }

  function closeForm() {
    setOpen(false)
    setEditingId(null)
    setDraft(emptyDraft(startDate))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFeedback('')
    setError('')
    try {
      const input = {
        weekStart: draft.weekStart,
        patternType: draft.patternType.trim(),
        description: draft.description.trim(),
        evidenceCount: Number(draft.evidenceCount),
        confidence: Number(draft.confidence),
        keyNutrientGap: draft.keyNutrientGap.trim() || null,
      }
      if (editingId) await mutations.patternUpdate.mutateAsync({ id: editingId, input })
      else await mutations.patternCreate.mutateAsync(input)
      setFeedback(editingId ? 'Observation updated.' : 'Observation saved.')
      closeForm()
    } catch (cause) { setError(readableError(cause)) }
  }

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Saved eating pattern observations</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-ink">Hunger pattern records</h2>
            <span className="rounded-full bg-cream px-2.5 py-0.5 text-[11px] font-semibold text-ink">{records.length} {records.length === 1 ? 'record' : 'records'}</span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">Record personal hunger observations, eating cues, and context.</p>
        </div>
        <Button className="min-h-10 px-3 text-xs" icon={Plus} onClick={() => { setDraft(emptyDraft(startDate)); setEditingId(null); setOpen((value) => !value) }} variant="light">Record observation</Button>
      </div>
      {feedback ? <p role="status" className="mt-4 rounded-tile bg-accent-soft p-3 text-sm text-ink">{feedback}</p> : null}
      {error ? <p role="alert" className="mt-4 rounded-tile border border-accent bg-screen p-3 text-sm text-ink">{error}</p> : null}
      {query.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading your saved observations…</p> : null}
      {query.error ? <p role="alert" className="mt-4 text-sm text-ink">{readableError(query.error)}</p> : null}
      {!query.isLoading && !query.error && records.length === 0 ? <p className="mt-4 rounded-tile border border-dashed border-line bg-screen p-5 text-sm leading-6 text-muted">No saved pattern observations in this date range.</p> : null}
      <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
        {records.map((record) => (
          <article key={record.patternId} className="rounded-tile border border-line bg-screen p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Week of {formatWeekStart(record.weekStart)}</p><h3 className="mt-1 text-sm font-semibold text-ink">{record.patternType}</h3></div>
              <div className="flex gap-1"><button aria-label={`Edit ${record.patternType}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => startEdit(record)}><Pencil aria-hidden="true" className="size-4" /></button>{deleteId === record.patternId ? <><Button className="min-h-9 px-2 text-xs" disabled={mutations.patternDelete.isPending} onClick={async () => { try { await mutations.patternDelete.mutateAsync(record.patternId); setDeleteId(null); setFeedback('Observation deleted.') } catch (cause) { setError(readableError(cause)) } }} variant="sand">Confirm delete</Button><Button className="min-h-9 px-2 text-xs" onClick={() => setDeleteId(null)} variant="light">Keep</Button></> : <button aria-label={`Delete ${record.patternType}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setDeleteId(record.patternId)}><Trash2 aria-hidden="true" className="size-4" /></button>}</div>
            </div>
            <p className="mt-3 text-sm leading-6 text-panel">{record.description}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]"><span className="rounded-full bg-surface px-2.5 py-1 text-muted">{record.evidenceCount} {record.evidenceCount === 1 ? 'occurrence' : 'occurrences'}</span><span className="rounded-full bg-accent-soft px-2.5 py-1 text-ink">Hunger level {Math.max(1, Math.round(record.confidence * 10))} / 10</span>{record.keyNutrientGap ? <span className="rounded-full bg-surface px-2.5 py-1 text-muted">{record.keyNutrientGap}</span> : null}</div>
          </article>
        ))}
      </div>
      {open ? (
        <form onSubmit={save} className="mt-5 rounded-tile bg-screen p-4">
          <h3 className="mb-3 text-sm font-semibold text-ink">{editingId ? 'Edit recorded observation' : 'Record an observation'}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Input label="Observation date" type="date" required value={draft.weekStart} onChange={(event) => setDraft({ ...draft, weekStart: event.target.value })} variant="light" />
            <label className="grid gap-1.5 text-sm font-medium text-ink">
              Eating cue or pattern
              <select
                className="min-h-11 rounded-tile border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                value={cuePresets.includes(draft.patternType) ? draft.patternType : 'Other'}
                onChange={(event) => setDraft({ ...draft, patternType: event.target.value })}
              >
                {cuePresets.map((preset) => <option key={preset} value={preset}>{preset}</option>)}
              </select>
            </label>
            <Input label="Occurrences" type="number" min="1" max="1000000" step="1" required value={draft.evidenceCount} onChange={(event) => setDraft({ ...draft, evidenceCount: event.target.value })} variant="light" />
            <label className="grid gap-1.5 text-sm font-medium text-ink">
              Hunger level (1–10)
              <select
                className="min-h-11 rounded-tile border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                value={String(Math.min(10, Math.max(1, Math.round((Number(draft.confidence) || 0.5) * 10))))}
                onChange={(event) => setDraft({ ...draft, confidence: String(Number(event.target.value) / 10) })}
              >
                {Object.entries(hungerScaleLabels).map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            </label>
            <Input label="Notes or mood context · optional" maxLength={180} placeholder="e.g. Calm, rushed afternoon" value={draft.keyNutrientGap} onChange={(event) => setDraft({ ...draft, keyNutrientGap: event.target.value })} variant="light" />
            <label className="grid gap-2 text-sm font-medium text-ink sm:col-span-2 xl:col-span-3">Situation &amp; time description
              <textarea className="min-h-24 rounded-tile border border-line bg-surface p-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" placeholder="e.g. Around 4:30 PM between meetings, felt hungry before dinner" required maxLength={2000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
            </label>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">Use records or observations you can support. This field does not generate insight or infer a cause.</p>
          <div className="mt-4 flex flex-wrap gap-2"><Button className="min-h-11" disabled={mutations.patternCreate.isPending || mutations.patternUpdate.isPending} loading={mutations.patternCreate.isPending || mutations.patternUpdate.isPending} type="submit" variant="dark">{editingId ? 'Save observation' : 'Save observation'}</Button><Button className="min-h-11" onClick={closeForm} variant="light">Cancel</Button></div>
        </form>
      ) : null}
    </Card>
  )
}
