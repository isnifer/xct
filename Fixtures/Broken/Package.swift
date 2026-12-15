// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "Broken",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "Broken"),
    .testTarget(name: "BrokenTests", dependencies: ["Broken"]),
  ]
)
