import { styleText } from 'node:util'
import type SetupCheck from '@xct/application/responses/SetupCheck'
import * as Match from 'effect/Match'
import refuse from '#cli/errors/refuse'

/**
 * What `xct doctor` found, as the Swift xct wrote it: the configuration file, a line per check with its mark, `✓` ok,
 * `!` worth a look, `×` a problem, its subject and what it found, then `ready` or how many problems there are.
 */
export default function formatSetupChecks(file: string, checks: ReadonlyArray<SetupCheck>): string {
  const problems = checks.filter(check => check.level === 'failure').length
  const lines = checks.map(({ level, finding }) => {
    const [subject, message] = Match.valueTags(finding, {
      ConfigValid: () => ['xct.config.ts', 'is a valid configuration'],
      ConfigRefused: ({ error }) => ['xct.config.ts', refuse(error).reason],
      XcodeFound: ({ version }) => ['Xcode', version],
      XcodeTooOld: ({ version, minimum }) => [
        'Xcode',
        `${version}: xct needs Xcode ${minimum} or newer; install it and select it with sudo xcode-select -s <path to Xcode.app>`,
      ],
      XcodeWithoutSourceLocations: ({ version }) => [
        'Xcode',
        `${version}: its result bundles give failures without their file and line`,
      ],
      XcodeMissing: ({ error }) => ['Xcode', error.reason],
      DeviceUnused: ({ device }) => [
        `device ${device}`,
        "no run tests on it: add it to a run's devices, or remove it",
      ],
      MacFound: ({ device }) => [`device ${device}`, 'this Mac'],
      SimulatorFound: ({ device, simulator, runtime, exists }) => [
        `device ${device}`,
        `simulator ${simulator} · ${runtime}${exists ? '' : ', created on the first run'}`,
      ],
      SimulatorMissing: ({ device, error }) => [`device ${device}`, refuse(error).reason],
      PhysicalFound: ({ device, name }) => [`device ${device}`, name],
      PhysicalUnreachable: ({ device, name }) => [
        `device ${device}`,
        `${name} is paired but not reachable now: unlock it and keep it on this Mac's network, or test without it`,
      ],
      PhysicalNotPaired: ({ device, udid }) => [
        `device ${device}`,
        `${udid} is not paired with this Mac: pair it in Xcode > Window > Devices and Simulators, or fix the udid (xcrun devicectl list devices shows the paired ones)`,
      ],
      PhysicalOtherPlatform: ({ device, name, platform, expected }) => [
        `device ${device}`,
        `${name} is a ${platform} device, not ${expected}`,
      ],
      PairedDevicesMissing: ({ device, error }) => [
        `device ${device}`,
        `cannot list the devices paired with this Mac: ${error.reason}`,
      ],
      RunLocated: ({ run, scheme, devices }) => [
        `run ${run}`,
        `${scheme} on ${devices.join(', ')}`,
      ],
      RunPathMissing: ({ run, path }) => [
        `run ${run}`,
        `${path} does not exist; paths are relative to xct.config.ts`,
      ],
      RunSchemeMissing: ({ run, scheme, schemes }) => [
        `run ${run}`,
        `no scheme "${scheme}"; there are: ${schemes.join(', ')}`,
      ],
      RunNotLocated: ({ run, error }) => [`run ${run}`, refuse(error).reason],
    })
    const mark = {
      ok: styleText('green', '✓'),
      warning: styleText('yellow', '!'),
      failure: styleText('red', '×'),
    }[level]
    return ` ${mark} ${subject}: ${message}`
  })

  return [
    styleText('dim', ` ${file}`),
    ...lines,
    '',
    problems === 0
      ? styleText('green', ' ready')
      : styleText('red', ` ${problems} problem${problems === 1 ? '' : 's'}`),
  ].join('\n')
}
