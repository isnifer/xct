// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "Snapshots",
  platforms: [.macOS(.v15)],
  dependencies: [.package(url: "https://github.com/pointfreeco/swift-snapshot-testing", exact: "1.19.7")],
  targets: [
    .testTarget(
      name: "SnapshotsTests", dependencies: [.product(name: "SnapshotTesting", package: "swift-snapshot-testing")])
  ]
)
