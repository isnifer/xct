import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import decodeXctConfig from '#application/config/decodeXctConfig'
import type XctConfig from '#application/config/XctConfig'
import NoSchemeToTest from '#application/errors/NoSchemeToTest'
import NoXcodeContainer from '#application/errors/NoXcodeContainer'
import XctConfigExists from '#application/errors/XctConfigExists'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SetupQuestions from '#application/ports/SetupQuestions'
import SimulatorPool from '#application/ports/SimulatorPool'
import XctConfigSource from '#application/ports/XctConfigSource'
import CreateConfigUseCase from './CreateConfigUseCase'

const DIRECTORY = '/work'
const FILE = '/work/xct.config.ts'
const RUNTIMES = [
  { platform: 'iOS', version: '18.3.1', models: ['iPhone 16'] },
  { platform: 'iOS', version: '27.3', models: ['iPhone 18 Pro', 'iPhone 18 Pro Max'] },
  { platform: 'tvOS', version: '27.0', models: ['Apple TV'] },
] as const

type Container = { readonly kind: 'package' | 'project' | 'workspace'; readonly path: string }

const createConfig = ({
  exists = false,
  containers,
  schemes,
  answers,
}: {
  exists?: boolean
  containers: ReadonlyArray<Container>
  schemes: Record<string, ReadonlyArray<string>>
  answers: Record<string, ReadonlyArray<number>>
}) => {
  const asked: Array<{ question: string; choices: ReadonlyArray<string> }> = []
  const written: Array<typeof XctConfig.Encoded> = []
  const answer = (question: string, choices: ReadonlyArray<string>) => {
    asked.push({ question, choices })
    return Effect.succeed(answers[question])
  }

  return CreateConfigUseCase.use(useCase => useCase.execute(DIRECTORY)).pipe(
    Effect.map(file => ({ file, asked, written })),
    Effect.mapError(error => ({ error, asked, written })),
    Effect.provide(
      CreateConfigUseCase.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(XctConfigSource, {
              create: () =>
                exists
                  ? Effect.fail(new XctConfigExists({ file: FILE }))
                  : Effect.succeed({
                      file: FILE,
                      write: config => Effect.sync(() => written.push(config)),
                    }),
            }),
            Layer.mock(SchemeCatalog, {
              containers: () => Effect.succeed(containers),
              list: (directory, container) =>
                Effect.succeed(schemes[container === null ? directory : container.path]),
            }),
            Layer.mock(SimulatorPool, { runtimes: Effect.succeed(RUNTIMES) }),
            Layer.mock(SetupQuestions, {
              pickMany: answer,
              pickOne: (question, choices) =>
                Effect.map(answer(question, choices), ([index]) => index),
            }),
            Path.layer,
          ),
        ),
      ),
    ),
  )
}

describe(CreateConfigUseCase, () => {
  it.effect('refuses before any question when the directory has a configuration', () =>
    Effect.gen(function* () {
      const { error, asked } = yield* Effect.flip(
        createConfig({ exists: true, containers: [], schemes: {}, answers: {} }),
      )

      expect(error).toStrictEqual(new XctConfigExists({ file: FILE }))
      expect(asked).toStrictEqual([])
    }),
  )

  it.effect('refuses when no project, workspace or package is there to test', () =>
    Effect.gen(function* () {
      const { error } = yield* Effect.flip(
        createConfig({ containers: [], schemes: {}, answers: {} }),
      )

      expect(error).toStrictEqual(new NoXcodeContainer({ directory: DIRECTORY }))
    }),
  )

  it.effect('refuses a picked project without a scheme', () =>
    Effect.gen(function* () {
      const { error, written } = yield* Effect.flip(
        createConfig({
          containers: [{ kind: 'project', path: 'App/App.xcodeproj' }],
          schemes: { '/work/App/App.xcodeproj': [] },
          answers: { 'Test which?': [0] },
        }),
      )

      expect(error).toStrictEqual(new NoSchemeToTest({ path: 'App/App.xcodeproj' }))
      expect(written).toStrictEqual([])
    }),
  )

  it.effect(
    'tests a package with the scheme of all its targets, on this Mac only, asking nothing else',
    () =>
      Effect.gen(function* () {
        const { file, asked, written } = yield* createConfig({
          containers: [{ kind: 'package', path: '.' }],
          schemes: { '/work': ['Sample', 'Sample-Package', 'Tool'] },
          answers: { 'Test which?': [0], 'Test on?': [0] },
        })

        expect(file).toBe(FILE)
        expect(asked).toStrictEqual([
          { question: 'Test which?', choices: ['this directory (package)'] },
          {
            question: 'Test on?',
            choices: ['this Mac', 'iOS simulator', 'tvOS simulator'],
          },
        ])
        expect(written).toStrictEqual([
          {
            macs: { mac: {} },
            runs: [{ name: 'sample', scheme: 'Sample-Package', devices: ['mac'] }],
          },
        ])
      }),
  )

  it.effect(
    'writes a valid configuration of the picked schemes on the picked simulators of the newest OS',
    () =>
      Effect.gen(function* () {
        const { asked, written } = yield* createConfig({
          containers: [
            { kind: 'project', path: 'App/App.xcodeproj' },
            { kind: 'workspace', path: 'App.xcworkspace' },
          ],
          schemes: { '/work/App/App.xcodeproj': ['App', 'AppUITests'] },
          answers: {
            'Test which?': [0],
            'Which schemes of App/App.xcodeproj?': [0, 1],
            'Test on?': [1],
            'Which iOS version?': [0],
            'Which iOS models?': [0, 1],
            'Devices for the run app?': [0],
            'Devices for the run appuitests?': [1],
          },
        })

        expect(
          asked.find(({ question }) => question === 'Which iOS version?')?.choices,
        ).toStrictEqual(['27.3', '18.3.1'])
        expect(written).toStrictEqual([
          {
            simulators: {
              'iphone-18-pro': { platform: 'iOS', model: 'iPhone 18 Pro', os: '27.3' },
              'iphone-18-pro-max': { platform: 'iOS', model: 'iPhone 18 Pro Max', os: '27.3' },
            },
            runs: [
              {
                name: 'app',
                project: 'App/App.xcodeproj',
                scheme: 'App',
                devices: ['iphone-18-pro'],
              },
              {
                name: 'appuitests',
                project: 'App/App.xcodeproj',
                scheme: 'AppUITests',
                devices: ['iphone-18-pro-max'],
              },
            ],
          },
        ])
        yield* decodeXctConfig(written[0], FILE)
      }),
  )
})
