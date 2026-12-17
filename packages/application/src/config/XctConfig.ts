import * as Schema from 'effect/Schema'
import ConfigName from '#application/config/ConfigName'
import PhysicalDevice from '#application/config/PhysicalDevice'
import Simulator from '#application/config/Simulator'
import TestRun from '#application/config/TestRun'

const DEVICE_SECTIONS = ['macs', 'simulators', 'physicalDevices'] as const

const isConfigName = Schema.is(ConfigName)
const DevicesByName = <S extends Schema.Top>(device: S) =>
  Schema.Record(Schema.String, device).check(
    Schema.makeFilter(devices =>
      Object.keys(devices)
        .filter(name => !isConfigName(name))
        .map(name => ({
          path: [name],
          issue: 'must be lower case letters, digits and dashes, starting with a letter or a digit',
        })),
    ),
  )

/**
 * `xct.config.ts`: the Macs, simulators and physical devices xct tests on, and the runs it makes on them. Every device
 * of a run is declared once, under one name, and every run has its own name.
 */
const XctConfig = Schema.Struct({
  /** This Mac, under a name; it takes no settings. */
  macs: Schema.optionalKey(
    DevicesByName(
      Schema.Record(
        Schema.String,
        Schema.Never.annotate({ message: 'is not a key of a Mac: a Mac takes no keys' }),
      ),
    ),
  ),
  simulators: Schema.optionalKey(DevicesByName(Simulator)),
  physicalDevices: Schema.optionalKey(DevicesByName(PhysicalDevice)),
  runs: Schema.Array(TestRun).check(
    Schema.isMinLength(1, {
      message: 'needs at least one run, e.g. { name: "tests", devices: ["mac"] }',
    }),
  ),
}).check(
  Schema.makeFilter(config => {
    const sections = DEVICE_SECTIONS.flatMap(section =>
      Object.keys(config[section] ?? {}).map(name => ({ section, name })),
    )
    const declared = [...new Set(sections.map(({ name }) => name))].toSorted((a, b) =>
      a.localeCompare(b),
    )
    const runNames = config.runs.map(run => run.name)

    return [
      ...sections
        .filter(({ name }, index) => sections.findIndex(other => other.name === name) < index)
        .map(({ section, name }) => ({
          path: [section, name],
          issue: `"${name}" names another device too`,
        })),
      ...config.runs.flatMap((run, index) => [
        ...(run.devices.length === 0
          ? [
              {
                path: ['runs', index, 'devices'],
                issue: `needs at least one of ${declared.join(', ')}`,
              },
            ]
          : []),
        ...run.devices.flatMap((device, position) =>
          declared.includes(device)
            ? run.devices.indexOf(device) < position
              ? [
                  {
                    path: ['runs', index, 'devices', position],
                    issue: `"${device}" is listed twice`,
                  },
                ]
              : []
            : [
                {
                  path: ['runs', index, 'devices', position],
                  issue: `"${device}" is not a device of macs, simulators or physicalDevices: ${declared.join(', ')}`,
                },
              ],
        ),
        ...(runNames.indexOf(run.name) < index
          ? [{ path: ['runs', index, 'name'], issue: `"${run.name}" names another run too` }]
          : []),
      ]),
    ]
  }),
)

export default XctConfig
