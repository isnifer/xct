/**
 * The tests split between at most `workers` shards, a suite (an identifier without its last part) kept whole: the longest
 * suite first, each to the shard with the least time so far, as vitest sequences files by their cached durations. A
 * test without a duration counts as the mean of the known ones, or 1 when none is known.
 */
export default function splitIntoShards(
  identifiers: ReadonlyArray<string>,
  workers: number,
  durations: Readonly<Record<string, number>>,
): ReadonlyArray<ReadonlyArray<string>> {
  const suites = Map.groupBy(identifiers, identifier =>
    identifier.slice(0, identifier.lastIndexOf('/')),
  )
  const known = identifiers.flatMap(identifier => durations[identifier] ?? [])
  const unknown =
    known.length === 0 ? 1 : known.reduce((sum, duration) => sum + duration, 0) / known.length
  const weighed = [...suites]
    .map(([suite, tests]) => ({
      suite,
      tests,
      time: tests.reduce((sum, test) => sum + (durations[test] ?? unknown), 0),
    }))
    .toSorted((a, b) => (a.time === b.time ? a.suite.localeCompare(b.suite) : b.time - a.time))
  const shards = Array.from({ length: Math.min(workers, suites.size) }, () => ({
    tests: new Array<string>(),
    time: 0,
  }))
  for (const { tests, time } of weighed) {
    const lightest = shards.reduce((least, shard) => (shard.time < least.time ? shard : least))
    lightest.tests.push(...tests)
    lightest.time += time
  }
  return shards.map(({ tests }) => tests).filter(tests => tests.length > 0)
}
