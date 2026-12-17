import * as Schema from 'effect/Schema'

/** The project or workspace xcodebuild opens, by its path; a Swift package has none, its directory is the container. */
const XcodeContainer = Schema.Union([
  Schema.TaggedStruct('Project', { path: Schema.NonEmptyString }),
  Schema.TaggedStruct('Workspace', { path: Schema.NonEmptyString }),
]).annotate({ identifier: 'XcodeContainer' })
type XcodeContainer = typeof XcodeContainer.Type

export default XcodeContainer
