import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRefreshRequestId, SingleFlightRefreshRunner } from '../src/lib/recommendationRefresh.ts'

test('createRefreshRequestId generates unique non-empty request identifiers', () => {
  const ids = new Set<string>()
  for (let i = 0; i < 20; i += 1) {
    const id = createRefreshRequestId()
    assert.ok(id.startsWith('refresh_'))
    assert.equal(ids.has(id), false)
    ids.add(id)
  }
})

test('SingleFlightRefreshRunner deduplicates rapid concurrent refresh clicks', async () => {
  const runner = new SingleFlightRefreshRunner<string>()
  let calls = 0
  const task = () => new Promise<string>((resolve) => {
    calls += 1
    setTimeout(() => resolve(`result-${calls}`), 15)
  })
  const [a, b, c] = await Promise.all([runner.run(task), runner.run(task), runner.run(task)])
  assert.equal(calls, 1)
  assert.equal(a, 'result-1')
  assert.equal(b, 'result-1')
  assert.equal(c, 'result-1')

  const next = await runner.run(task)
  assert.equal(calls, 2)
  assert.equal(next, 'result-2')
})
