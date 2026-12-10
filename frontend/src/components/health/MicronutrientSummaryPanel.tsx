import { Card } from '../ui'
import { getDateTimeBoundsInTimezone } from '../../lib/date'
import { usePostgresNutritionDetails } from '../../hooks/usePostgresHealthTracking'
import { nutritionDetailFields } from '../../lib/nutrientDetails'

function detailValue(value: number | null, unit: string) {
  return value === null ? 'Not estimated' : `${Number(value.toFixed(2)).toLocaleString()} ${unit}`
}

export function MicronutrientSummaryPanel({ date, timezone }: { date: string; timezone: string }) {
  const bounds = getDateTimeBoundsInTimezone(date, timezone)
  const query = usePostgresNutritionDetails({ ...bounds, timezone })
  const summary = query.data

  return <Card className="min-w-0">
    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Daily nutrient details</p>
    <h2 className="mt-1 text-base font-semibold text-ink">Additional nutrient details</h2>
    <p className="mt-1 text-xs leading-5 text-muted">Includes nutrition from your recorded meals. Blank values mean a nutrient was not recorded.</p>
    {query.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading nutrient details…</p> : null}
    {query.error ? <p role="alert" className="mt-4 rounded-tile bg-accent-soft p-3 text-sm text-ink">{query.error instanceof Error ? query.error.message : 'Nutrient details could not be loaded.'}</p> : null}
    {!query.isLoading && !query.error && summary?.mealCount === 0 ? <p className="mt-4 rounded-tile border border-dashed border-line bg-screen p-4 text-sm text-muted">No meal nutrient details recorded for this date.</p> : null}
    {summary && summary.mealCount > 0 ? <>
      <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-muted">
        <span className="rounded-full bg-screen px-3 py-1">Unknown source: {summary.sourceCounts.unknown}</span>
        <span className="rounded-full bg-screen px-3 py-1">User-entered: {summary.sourceCounts.userEntered}</span>
        <span className="rounded-full bg-screen px-3 py-1">Verified source: {summary.sourceCounts.verified}</span>
        <span className="rounded-full bg-cream px-3 py-1">Estimated nutrition: {summary.sourceCounts.estimated}</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {nutritionDetailFields.map(({ key: field, label, unit }) => {
          const item = summary.nutrients[field]
          return <div key={field} className="rounded-tile border border-line bg-screen p-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 text-sm font-semibold text-ink">{detailValue(item?.total ?? null, unit)}</dd>
            <dd className="mt-1 text-[10px] text-muted">Recorded in {item?.recordedMeals ?? 0} meal{item?.recordedMeals === 1 ? '' : 's'}</dd>
          </div>
        })}
      </dl>
      {summary.sourceCounts.verified === 0 ? <p className="mt-3 text-[11px] leading-5 text-muted">No nutrition values in these meal snapshots have a verified source record yet.</p> : null}
    </> : null}
  </Card>
}
