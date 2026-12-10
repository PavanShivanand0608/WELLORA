import { useMemo, useState } from 'react'
import { Activity, Droplets, Flame, RefreshCw, ShieldAlert, Sparkles, Sprout, Wheat, type LucideIcon } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, Button, Card } from '../ui'
import { usePersonalizedNutrition } from '../../hooks/useAnalytics'
import type { PersonalizedNutrientItem } from '../../api/analytics'
import { statusLabel } from '../../lib/personalizedNutrition'

export { statusLabel }

type FilterTab = 'ALL' | 'MACROS' | 'VITAMINS' | 'MINERALS' | 'OTHER' | 'ATTENTION'

const MACRO_SET = new Set(['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG'])
const VITAMIN_SET = new Set(['vitaminA_ug', 'vitaminC_mg', 'vitaminD_ug', 'vitaminE_mg', 'vitaminB12_ug', 'vitaminB9_ug'])
const MINERAL_SET = new Set(['sodiumMg', 'potassium_mg', 'calcium_mg', 'iron_mg', 'magnesium_mg', 'zinc_mg'])
const OTHER_SET = new Set(['saturatedFatG', 'addedSugarsG', 'cholesterol_mg'])

function statusTone(status: PersonalizedNutrientItem['status']): 'regular' | 'unplanned' | 'neutral' {
  if (status === 'ON_TRACK') return 'regular'
  if (status === 'LOW' || status === 'ABOVE_UPPER_LIMIT' || status === 'NEAR_UPPER_LIMIT') return 'unplanned'
  return 'neutral'
}

function nutrientVisual(key: string): { icon: LucideIcon; iconClass: string; fillClass: string } {
  if (key === 'calories') return { icon: Flame, iconClass: 'bg-accent-soft text-ink', fillClass: 'bg-accent' }
  if (key === 'proteinG') return { icon: Sprout, iconClass: 'bg-accent-soft text-ink', fillClass: 'bg-accent' }
  if (key === 'carbsG' || key === 'fiberG') return { icon: Wheat, iconClass: 'bg-cream text-panel', fillClass: 'bg-backdrop' }
  if (key === 'fatG') return { icon: Droplets, iconClass: 'bg-sand text-ink', fillClass: 'bg-panel' }
  if (OTHER_SET.has(key)) return { icon: ShieldAlert, iconClass: 'bg-sand text-ink', fillClass: 'bg-panel' }
  if (VITAMIN_SET.has(key)) return { icon: Sparkles, iconClass: 'bg-cream text-panel', fillClass: 'bg-accent' }
  return { icon: Activity, iconClass: 'bg-screen text-ink', fillClass: 'bg-panel' }
}

export function PersonalizedNutrientBoard({ selectedDate }: { selectedDate: string }) {
  const [rangeDays, setRangeDays] = useState<1 | 7 | 30>(1)
  const [tab, setTab] = useState<FilterTab>('ALL')
  const query = usePersonalizedNutrition(selectedDate, rangeDays)
  const data = query.data?.dateKey === selectedDate ? query.data : undefined

  const filteredNutrients = useMemo(() => {
    if (!data) return []
    if (tab === 'MACROS') return data.nutrients.filter((n) => MACRO_SET.has(n.key))
    if (tab === 'VITAMINS') return data.nutrients.filter((n) => VITAMIN_SET.has(n.key))
    if (tab === 'MINERALS') return data.nutrients.filter((n) => MINERAL_SET.has(n.key))
    if (tab === 'OTHER') return data.nutrients.filter((n) => OTHER_SET.has(n.key))
    if (tab === 'ATTENTION') return data.nutrientsNeedingAttention
    return data.nutrients
  }, [data, tab])

  const chartData = useMemo(() => {
    if (!data) return []
    return data.nutrients
      .filter((n) => n.percentage !== null)
      .slice(0, 12)
      .map((n) => ({
        name: n.name.replace('Vitamin ', 'Vit '),
        percent: Math.min(n.percentage ?? 0, 150),
      }))
  }, [data])

  return (
    <section aria-labelledby="personalized-nutrients-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="personalized-nutrients-title" className="text-lg font-semibold text-ink">
            All 20 personalized nutrients
          </h2>
          <p className="text-xs text-muted">
            {data ? `${data.referenceStandard} · ${data.isHistoricalSnapshot ? 'Historical daily snapshot' : 'Personalized daily targets'}` : 'Personalized daily targets and intake'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Nutrient summary range">
          {([
            [1, 'Today'],
            [7, 'Weekly (7d)'],
            [30, 'Monthly (30d)'],
          ] as const).map(([days, label]) => (
            <button
              key={days}
              type="button"
              onClick={() => setRangeDays(days)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                rangeDays === days ? 'border-ink bg-ink text-cream' : 'border-line bg-surface text-ink hover:bg-cream'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {query.isLoading || query.isFetching && !data ? (
        <div role="status" aria-label="Loading personalized nutrients" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Card key={idx} className="animate-pulse space-y-4 p-5">
              <div className="flex items-center justify-between">
                <div className="h-4 w-24 rounded bg-line" />
                <div className="h-4 w-10 rounded bg-line" />
              </div>
              <div className="h-7 w-20 rounded bg-line" />
              <div className="h-3 w-32 rounded bg-line" />
              <div className="h-2.5 w-full rounded-full bg-line" />
            </Card>
          ))}
        </div>
      ) : query.isError ? (
        <Card role="alert" className="flex flex-wrap items-center justify-between gap-4 border border-accent bg-accent-soft/40 p-5 text-sm text-ink">
          <div>
            <p className="font-semibold">Personalized nutrient goals could not be loaded.</p>
            <p className="mt-1 text-xs text-muted">
              {query.error instanceof Error ? query.error.message : 'Please try again.'}
            </p>
          </div>
          <Button
            className="min-h-10 px-4 text-xs"
            icon={RefreshCw}
            onClick={() => void query.refetch()}
            variant="dark"
          >
            Retry
          </Button>
        </Card>
      ) : data ? (
        <>
          {data.medicalDisclaimer ? (
            <Card className="border border-accent bg-accent-soft/50 p-4 text-xs text-ink">
              {data.medicalDisclaimer}
            </Card>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-muted">Targets set</p>
              <p className="mt-1 text-xl font-semibold text-ink">{data.overallSummary.targetsAvailableCount} / 20</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted">On track</p>
              <p className="mt-1 text-xl font-semibold text-ink">{data.overallSummary.onTrackCount}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted">Below target</p>
              <p className="mt-1 text-xl font-semibold text-ink">{data.overallSummary.belowTargetCount}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted">Near / above limit</p>
              <p className="mt-1 text-xl font-semibold text-ink">{data.overallSummary.nearOrAboveUpperLimitCount}</p>
            </Card>
          </div>

          {chartData.length > 0 ? (
            <Card className="p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
                Percent of personalized target ({rangeDays === 1 ? 'today' : `${rangeDays}-day total`})
              </p>
              <div className="h-48 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5DDD3" />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6E665F' }} interval={0} angle={-20} textAnchor="end" height={44} />
                    <YAxis tick={{ fontSize: 10, fill: '#6E665F' }} unit="%" domain={[0, 150]} />
                    <Tooltip formatter={(v) => [`${v}%`, 'Target progress']} />
                    <Bar dataKey="percent" fill="#E88B5D" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          ) : null}

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Nutrient category filter">
            {([
              ['ALL', `All nutrients (${data.nutrients.length})`],
              ['MACROS', 'Macronutrients (5)'],
              ['VITAMINS', 'Vitamins (6)'],
              ['MINERALS', 'Minerals (6)'],
              ['OTHER', 'Other nutrients (3)'],
              ['ATTENTION', `Needs attention (${data.nutrientsNeedingAttention.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === key ? 'border-ink bg-ink text-cream' : 'border-line bg-surface text-ink hover:bg-cream'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredNutrients.length === 0 ? (
            <Card className="p-4 text-sm text-muted">
              No nutrients currently flagged in this view.
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {filteredNutrients.map((item) => {
                const { icon: Icon, iconClass, fillClass } = nutrientVisual(item.key)
                const targetLine = item.dailyTarget !== null
                  ? `Daily target: ${item.dailyTarget.toLocaleString()} ${item.unit}`
                  : item.upperLimit !== null
                    ? `Upper limit: ${item.upperLimit.toLocaleString()} ${item.unit}`
                    : 'Goal unavailable'
                const remainingLine = item.exceededBy && item.exceededBy > 0
                  ? `Over by ${item.exceededBy.toLocaleString()} ${item.unit}`
                  : item.remaining !== null
                    ? `${item.remaining.toLocaleString()} ${item.unit} remaining`
                    : item.dailyTarget === null && item.upperLimit === null
                      ? 'Complete assessment for target'
                      : 'No meal values recorded'
                const barWidth = item.percentage !== null ? Math.min(100, item.percentage) : 0
                return (
                  <Card key={item.key} className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={`grid size-9 shrink-0 place-items-center rounded-tile ${iconClass}`}>
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <h3 className="truncate text-sm font-semibold text-ink">{item.name}</h3>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-muted">
                        {item.percentage !== null ? `${item.percentage}%` : '—'}
                      </span>
                    </div>

                    <p className="mt-4 text-2xl font-semibold tracking-tight tabular-nums text-ink">
                      {item.consumed !== null ? item.consumed.toLocaleString() : '—'}
                      <span className="ml-1 text-sm font-medium text-muted">
                        {item.consumed !== null ? item.unit : 'Not recorded'}
                      </span>
                    </p>

                    <p className="mt-1 text-xs text-muted">{targetLine}</p>
                    <p className="mt-0.5 text-xs text-muted">{remainingLine}</p>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <Badge variant={statusTone(item.status)}>{statusLabel(item.status)}</Badge>
                      <span className="text-[11px] text-muted">{item.referenceType.replaceAll('_', ' ')}</span>
                    </div>

                    <div
                      aria-label={`${item.name} progress`}
                      aria-valuemax={item.dailyTarget ?? item.upperLimit ?? 100}
                      aria-valuemin={0}
                      aria-valuenow={item.consumed ?? 0}
                      className="mt-3 h-2.5 overflow-hidden rounded-full bg-line"
                      role="progressbar"
                    >
                      <div className={`h-full rounded-full ${fillClass}`} style={{ width: `${barWidth}%` }} />
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}
