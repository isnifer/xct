import Foundation

/// Where a run's xcodebuild runs and which scheme it tests.
enum Schemes {
  /// The `-project`/`-workspace` arguments and the directory of a run, its paths relative to the configuration.
  static func location(of run: TestRun, in root: URL) -> (container: [String], directory: URL) {
    switch run.container {
    case .project(let path): (["-project", URL(fileURLWithPath: path, relativeTo: root).standardizedFileURL.path], root)
    case .workspace(let path): (["-workspace", URL(fileURLWithPath: path, relativeTo: root).standardizedFileURL.path], root)
    case .package(let path): ([], URL(fileURLWithPath: path, relativeTo: root).standardizedFileURL)
    case nil: ([], root)
    }
  }

  static func list(container: [String], directory: URL) throws -> [String] {
    struct List: Decodable {
      struct Container: Decodable { let schemes: [String] }
      let project: Container?
      let workspace: Container?
    }
    let list = try JSONDecoder().decode(
      List.self, from: Shell.capture(["xcodebuild", "-list", "-json"] + container, in: directory))
    return list.workspace?.schemes ?? list.project?.schemes ?? []
  }

  /// The one scheme of the container, or its `<Package>-Package` scheme that tests every target of a Swift package.
  static func detect(container: [String], directory: URL) throws -> String {
    let schemes = try list(container: container, directory: directory)
    if schemes.count == 1 { return schemes[0] }
    let packages = schemes.filter { $0.hasSuffix("-Package") }
    if packages.count == 1 { return packages[0] }
    throw XctError.configuration(
      schemes.isEmpty
        ? "no scheme found in \(directory.path): set the run's project, workspace or package to where the tests are"
        : "several schemes, name one in the run's scheme: \(schemes.joined(separator: ", "))")
  }
}
