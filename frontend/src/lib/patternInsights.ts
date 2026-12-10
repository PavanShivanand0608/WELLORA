import type { CountItem, DailyPatternPoint, PatternAnalytics } from './patternAnalytics'

export interface PatternInsight {
  title: string
  description: string
}

export type PatternInsightSource = Pick<PatternAnalytics,
  | 'mealCount'
  | 'cueTaggedCount'
  | 'cueDistribution'
  | 'daypartDistribution'
  | 'hungerCount'
  | 'mostCommonHunger'
  | 'hungerDistribution'
  | 'unplannedCount'
  | 'moodTransitionCount'
  | 'moodSameCount'
  | 'moodDifferentCount'
  | 'moodBeforeDistribution'
  | 'moodAfterDistribution'
> & {
  previousUnplannedCount?: number
  commonHours?: Array<{ hour: number; label: string; count: number }>
  unplannedDaypartDistribution?: CountItem[]
  dailyTrend?: DailyPatternPoint[]
}

export interface WeekdayWeekendSummary {
  weekdayMeals: number
  weekendMeals: number
  weekdayDays: number
  weekendDays: number
  weekdayAvg: number | null
  weekendAvg: number | null
}

export function computeWeekdayVsWeekend(dailyTrend: DailyPatternPoint[] | undefined): WeekdayWeekendSummary {
  if (!dailyTrend || dailyTrend.length === 0) {
    return { weekdayMeals: 0, weekendMeals: 0, weekdayDays: 0, weekendDays: 0, weekdayAvg: null, weekendAvg: null }
  }
  let weekdayMeals = 0
  let weekendMeals = 0
  let weekdayDays = 0
  let weekendDays = 0
  for (const day of dailyTrend) {
    const dow = new Date(`${day.dateKey}T12:00:00Z`).getUTCDay()
    if (dow === 0 || dow === 6) {
      weekendMeals += day.mealCount
      weekendDays += 1
    } else {
      weekdayMeals += day.mealCount
      weekdayDays += 1
    }
  }
  return {
    weekdayMeals,
    weekendMeals,
    weekdayDays,
    weekendDays,
    weekdayAvg: weekdayDays > 0 ? Math.round((weekdayMeals / weekdayDays) * 10) / 10 : null,
    weekendAvg: weekendDays > 0 ? Math.round((weekendMeals / weekendDays) * 10) / 10 : null,
  }
}

function uniqueTop(distribution: CountItem[]): CountItem | null {
  const nonZero = distribution.filter((item) => item.count > 0)
  if (!nonZero.length) return null
  const max = Math.max(...nonZero.map((item) => item.count))
  const top = nonZero.filter((item) => item.count === max)
  return top.length === 1 ? top[0] : null
}

export function generatePatternInsights(analytics: PatternInsightSource): PatternInsight[] {
  if (!analytics.mealCount) {
    return [{ title: 'A fresh start', description: 'Log a few meals to begin seeing your personal eating patterns here.' }]
  }

  const insights: PatternInsight[] = []
  if (analytics.cueTaggedCount >= 3) {
    const topCue = uniqueTop(analytics.cueDistribution)
    if (topCue) insights.push({ title: 'Eating cues', description: `${topCue.label} was recorded more often than other cues in this period (${topCue.count} of ${analytics.cueTaggedCount} cue-tagged entries).` })
    else insights.push({ title: 'Eating cues', description: `Your cue-tagged entries are spread across multiple cues. ${analytics.cueTaggedCount} entries include a recorded cue.` })
  } else {
    insights.push({ title: 'Eating cues', description: 'A few more cue-tagged entries will help reveal which eating cues appear most often.' })
  }

  if (analytics.mealCount >= 3) {
    const topTime = uniqueTop(analytics.daypartDistribution)
    const topHour = analytics.commonHours?.[0]
    if (topHour && topHour.count >= 2) {
      insights.push({
        title: 'Common meal time',
        description: `Meals were most commonly logged around ${topHour.label} (${topHour.count} of ${analytics.mealCount} recorded meals).`,
      })
    } else if (topTime) {
      insights.push({ title: 'Meal timing', description: `Most recorded meals occurred during ${topTime.label.toLowerCase()} (${topTime.count} of ${analytics.mealCount} entries).` })
    } else {
      insights.push({ title: 'Meal timing', description: 'Your recorded meals are spread across more than one time of day.' })
    }
  } else {
    insights.push({ title: 'Meal timing', description: `Log at least ${3 - analytics.mealCount} more meal${3 - analytics.mealCount === 1 ? '' : 's'} to begin seeing timing patterns.` })
  }

  if (analytics.hungerCount >= 3) {
    if (analytics.mostCommonHunger) insights.push({ title: 'Hunger check-ins', description: `Your most frequently recorded hunger level was ${analytics.mostCommonHunger.toLowerCase()} (${Math.max(...analytics.hungerDistribution.map((item) => item.count))} of ${analytics.hungerCount} check-ins).` })
    else insights.push({ title: 'Hunger check-ins', description: `Your ${analytics.hungerCount} recorded hunger levels are balanced across multiple levels.` })
  } else {
    insights.push({ title: 'Hunger check-ins', description: 'Record hunger levels a few more times to see which levels are most common.' })
  }

  if (analytics.unplannedCount >= 3) {
    const topUnplannedTime = uniqueTop(analytics.unplannedDaypartDistribution ?? [])
    const prevUnplanned = analytics.previousUnplannedCount
    const deltaNote = prevUnplanned !== undefined && analytics.unplannedCount !== prevUnplanned
      ? analytics.unplannedCount > prevUnplanned
        ? ` That is ${analytics.unplannedCount - prevUnplanned} more than the previous period.`
        : ` That is ${prevUnplanned - analytics.unplannedCount} fewer than the previous period.`
      : ''
    if (topUnplannedTime) insights.push({ title: 'Unplanned meals', description: `Unplanned entries appeared most often during ${topUnplannedTime.label.toLowerCase()} (${topUnplannedTime.count} of ${analytics.unplannedCount}).${deltaNote}` })
    else insights.push({ title: 'Unplanned meals', description: `You logged ${analytics.unplannedCount} unplanned entries across multiple times of day.${deltaNote}` })
  } else {
    insights.push({ title: 'Unplanned meals', description: 'More unplanned entries will help reveal when they tend to appear in your day.' })
  }

  const weekSplit = computeWeekdayVsWeekend(analytics.dailyTrend)
  if (analytics.mealCount >= 4 && weekSplit.weekdayAvg !== null && weekSplit.weekendAvg !== null && (weekSplit.weekdayMeals > 0 || weekSplit.weekendMeals > 0)) {
    insights.push({
      title: 'Weekday vs weekend',
      description: `You averaged ${weekSplit.weekdayAvg} meals/day on weekdays (${weekSplit.weekdayMeals} total) and ${weekSplit.weekendAvg} meals/day on weekends (${weekSplit.weekendMeals} total).`,
    })
  }

  if (analytics.moodTransitionCount >= 3) {
    insights.push({ title: 'Mood notes', description: `You recorded both before and after moods for ${analytics.moodTransitionCount} entries. ${analytics.moodSameCount} pairs used the same mood label and ${analytics.moodDifferentCount} used different labels; these are observed associations only.` })
  } else if (analytics.moodBeforeDistribution.length || analytics.moodAfterDistribution.length) {
    insights.push({ title: 'Mood notes', description: 'A few more entries with both mood fields can help summarize recorded mood pairs.' })
  }
  return insights.slice(0, 6)
}

export function generatePatternRecommendations(analytics: PatternInsightSource): PatternInsight[] {
  if (analytics.mealCount < 3) {
    return [{
      title: 'Build your baseline',
      description: 'Record at least 3 meals with times, and add optional hunger or eating cues in Quick Log when helpful.',
    }]
  }

  const recommendations: PatternInsight[] = []
  if (analytics.hungerCount < 3) {
    recommendations.push({
      title: 'Try occasional hunger check-ins',
      description: 'Adding a 1–5 hunger level before a few meals can help you notice how hunger relates to your meal timing.',
    })
  }
  if (analytics.unplannedCount >= 3) {
    const topUnplanned = uniqueTop(analytics.unplannedDaypartDistribution ?? [])
    recommendations.push({
      title: 'Plan ahead for busy times',
      description: topUnplanned
        ? `Since unplanned meals often happen in the ${topUnplanned.label.toLowerCase()}, keeping a planned snack or meal idea ready for that time can make choices easier.`
        : 'Keeping a few planned snack or meal ideas ready can help on busy days.',
    })
  }
  const topCue = analytics.cueTaggedCount >= 3 ? uniqueTop(analytics.cueDistribution) : null
  if (topCue && (topCue.key === 'STRESS' || topCue.key === 'BOREDOM')) {
    recommendations.push({
      title: `Notice ${topCue.label.toLowerCase()} moments`,
      description: `You noticed ${topCue.label.toLowerCase()} as a cue in ${topCue.count} entries. A brief pause or check-in before eating can help you choose intentionally.`,
    })
  }
  if (recommendations.length === 0) {
    recommendations.push({
      title: 'Keep your rhythm steady',
      description: 'Your logged meals show a consistent baseline. Continue recording meals and optional cues to spot longer-term shifts.',
    })
  }
  return recommendations
}
