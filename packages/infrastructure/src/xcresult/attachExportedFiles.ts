import TestResult from '@xct/domain/entities/TestResult'
import type AttachmentsManifest from '#infrastructure/xcresult/AttachmentsManifest'

/**
 * Each failed test with the files xcresulttool exported for it into `directory`. Files without an extension (UI
 * snapshots) open only in Xcode, so they are left out.
 */
export default function attachExportedFiles(
  tests: ReadonlyArray<TestResult>,
  manifest: typeof AttachmentsManifest.Type,
  directory: string,
): ReadonlyArray<TestResult> {
  return tests.map(test =>
    test.status === 'failed'
      ? TestResult.make({
          ...test,
          attachments: manifest
            .filter(
              entry =>
                entry.testIdentifier !== undefined
                && `${test.id.target}/${entry.testIdentifier}` === test.id.toString()
                && (entry.testIdentifierURL?.includes(`/${test.id.target}/`) ?? true),
            )
            .flatMap(entry => entry.attachments.map(attachment => attachment.exportedFileName))
            .filter(name => name.includes('.'))
            .map(name => `${directory}/${name}`),
        })
      : test,
  )
}
