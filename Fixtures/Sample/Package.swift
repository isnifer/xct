// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "Sample",
  platforms: [.macOS(.v14), .iOS(.v17), .tvOS(.v17), .watchOS(.v10), .visionOS(.v1)],
  products: [.library(name: "Sample", targets: ["Sample"])],
  targets: [
    .target(name: "Sample"),
    .testTarget(name: "SampleTests", dependencies: ["Sample"]),
  ]
)
