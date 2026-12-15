import Foundation

/// The events of xcodebuild's result stream (`-resultStreamPath`) that the live report shows. Apple does not document
/// this format, so it drives only the live lines; the final report comes from the result bundle (`ResultBundle`).
public enum StreamEvent: Equatable, Sendable {
  case testFinished(TestResult)
  case suiteFinished(target: String, suite: String)
  case other

  public static func decode(_ data: Data) throws -> StreamEvent {
    let decoder = JSONDecoder()
    switch try decoder.decode(Envelope.self, from: data).name.value {
    case "testFinished":
      let test = try decoder.decode(Event<TestFinishedPayload>.self, from: data).structuredPayload.test
      guard let duration = Double(test.duration.value) else {
        throw XctError.unexpectedOutput("a test duration that is not a number: \(test.duration.value)")
      }
      let status: TestStatus =
        switch test.testStatus.value {
        case "Success", "Expected Failure": .passed
        case "Skipped": .skipped
        default: .failed
        }
      let (target, suite, name) = try split(identifier: test.identifier.value, url: test.identifierURL.value)
      return .testFinished(
        TestResult(
          id: "\(target)/\(test.identifier.value)", target: target, suite: suite, name: name, status: status,
          duration: duration, issues: []))
    case "testSuiteFinished":
      let suite = try decoder.decode(Event<SuiteFinishedPayload>.self, from: data).structuredPayload.testIdentifier
      let target = try split(identifier: suite.identifier.value, url: suite.identifierURL.value).target
      return .suiteFinished(target: target, suite: suite.identifier.value)
    default:
      return .other
    }
  }

  /// `test://com.apple.xcode/<container>/<target>/…` and `Suite/Nested/test()`.
  static func split(identifier: String, url: String) throws -> (target: String, suite: String, name: String) {
    guard let components = URL(string: url)?.pathComponents, components.count > 2 else {
      throw XctError.unexpectedOutput("a test URL without a target: \(url)")
    }
    var path = identifier.split(separator: "/").map(String.init)
    let name = path.popLast() ?? identifier
    return (components[2], path.joined(separator: "/"), name)
  }
}

private struct Value<Wrapped: Decodable>: Decodable {
  let value: Wrapped
  enum CodingKeys: String, CodingKey { case value = "_value" }
}

private struct Envelope: Decodable { let name: Value<String> }

private struct Event<Payload: Decodable>: Decodable { let structuredPayload: Payload }

private struct TestFinishedPayload: Decodable {
  struct Test: Decodable {
    let identifier: Value<String>
    let identifierURL: Value<String>
    let duration: Value<String>
    let testStatus: Value<String>
  }
  let test: Test
}

private struct SuiteFinishedPayload: Decodable {
  struct Identifier: Decodable {
    let identifier: Value<String>
    let identifierURL: Value<String>
  }
  let testIdentifier: Identifier
}
