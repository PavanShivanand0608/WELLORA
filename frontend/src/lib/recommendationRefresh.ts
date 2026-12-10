export function createRefreshRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `refresh_${crypto.randomUUID()}`
  }
  return `refresh_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export class SingleFlightRefreshRunner<T> {
  private inFlight: Promise<T> | null = null

  run(task: () => Promise<T>): Promise<T> {
    if (this.inFlight) return this.inFlight
    const promise = task().finally(() => {
      this.inFlight = null
    })
    this.inFlight = promise
    return promise
  }
}
