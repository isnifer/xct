import { expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as SchemaIssue from 'effect/SchemaIssue'
import RunTestsRequest from './RunTestsRequest'

const choice = {
  start: '/work/App',
  runs: [],
  devices: [],
  physical: false,
  bail: 0,
  iterations: null,
  lastFailed: false,
  coverage: false,
  passWithNoTests: false,
  updateSnapshots: false,
  filters: [],
  xcodebuildArgs: [],
}

it.effect(
  'refuses a request that both retries failed tests and repeats tests until they fail',
  () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        RunTestsRequest.makeEffect({ ...choice, retry: 1, repeat: 2 }),
      )

      expect(SchemaIssue.makeFormatterDefault()(failure)).toBe(
        'a run retries its failed tests or repeats its tests until they fail, not both',
      )
    }),
)
