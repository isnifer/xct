import * as Schema from 'effect/Schema'

/** Subsystem logging levels accepted by `log config --subsystem <name> --mode level:<level>`. */
const LogLevel = Schema.Literals(['off', 'default', 'info', 'debug'])

/** Per-subsystem logging levels applied with `xcrun simctl spawn <udid> log config`. */
const Logging = Schema.Record(Schema.String, LogLevel).check(
  Schema.makeFilter(subsystems => {
    const names = Object.keys(subsystems)
    if (names.length === 0) {
      return 'must name at least one subsystem'
    }
    const invalid = names.flatMap(name =>
      name.length === 0
        ? [{ path: [name], issue: 'cannot be empty' }]
        : name.startsWith('-')
          ? [{ path: [name], issue: `"${name}" cannot start with "-"` }]
          : [],
    )
    return invalid.length > 0 ? invalid : undefined
  }),
)

export default Logging
