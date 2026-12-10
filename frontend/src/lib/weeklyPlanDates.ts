export function resolveEffectiveTimeZone(configuredTimeZone?: string | null): string {
  const trimmed = configuredTimeZone?.trim()
  if (trimmed) return trimmed
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function shiftCalendarDateKey(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) throw new RangeError('Date must use YYYY-MM-DD format.')
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

export function buildSevenDayDates(startDateKey: string): string[] {
  return Array.from({ length: 7 }, (_, index) => shiftCalendarDateKey(startDateKey, index))
}

export function hasPastPreviewDates(preview: Array<{ date: string }>, currentTodayKey: string): boolean {
  return preview.some((day) => day.date < currentTodayKey)
}

export function mergeValidCustomizedDays<
  TDay extends { date: string; dayIndex: number; meals: unknown[]; totals: unknown },
>(
  freshDays: TDay[],
  previousDays: TDay[],
  currentTodayKey: string,
): TDay[] {
  const validPreviousByDate = new Map(
    previousDays
      .filter((day) => day.date >= currentTodayKey)
      .map((day) => [day.date, day]),
  )
  return freshDays.map((freshDay) => {
    const preserved = validPreviousByDate.get(freshDay.date)
    if (!preserved) return freshDay
    return {
      ...preserved,
      dayIndex: freshDay.dayIndex,
    }
  })
}

export function hasMealSlotConflict(
  existingEntries: Array<{ plannedDateKey: string; mealType: string }>,
  dateKey: string,
  mealType: string,
): boolean {
  return existingEntries.some(
    (entry) => entry.plannedDateKey === dateKey && entry.mealType === mealType,
  )
}
