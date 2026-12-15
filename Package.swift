// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "xct",
  platforms: [.macOS(.v15)],
  products: [.executable(name: "xct", targets: ["xct"])],
  dependencies: [.package(url: "https://github.com/apple/swift-argument-parser", exact: "1.8.2")],
  targets: [
    .executableTarget(
      name: "xct",
      dependencies: ["XctCore", .product(name: "ArgumentParser", package: "swift-argument-parser")]
    ),
    .target(name: "XctCore"),
    .executableTarget(name: "xct-schema"),
    .testTarget(name: "XctCoreTests", dependencies: ["XctCore"], resources: [.copy("Resources")]),
  ]
)
