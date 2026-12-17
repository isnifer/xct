import * as Schema from 'effect/Schema'

/** The name of a device or a run, typed on the command line: `--device ipad-pro`, `--run ui`. */
const ConfigName = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/, {
    message: 'must be lower case letters, digits and dashes, starting with a letter or a digit',
  }),
)

export default ConfigName
