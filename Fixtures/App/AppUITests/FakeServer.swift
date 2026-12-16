import Foundation

/// An HTTP server inside the test runner that answers every request with `body`, on a fixed port.
final class FakeServer: @unchecked Sendable {
  enum Failure: Error { case bind(port: UInt16, errno: Int32) }

  #if os(tvOS)
    static let port: UInt16 = 18766
  #else
    static let port: UInt16 = 18765
  #endif
  static let body = "Hello from the runner"
  static var url: String { "http://127.0.0.1:\(port)/" }

  private let source: DispatchSourceRead
  private let stopped = DispatchSemaphore(value: 0)

  init() throws {
    let listener = socket(AF_INET, SOCK_STREAM, 0)
    var on: Int32 = 1
    setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
    var address = sockaddr_in()
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = Self.port.bigEndian
    address.sin_addr.s_addr = inet_addr("127.0.0.1")
    let bound = withUnsafePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    guard bound == 0, listen(listener, 8) == 0 else {
      let error = errno
      close(listener)
      throw Failure.bind(port: Self.port, errno: error)
    }
    source = DispatchSource.makeReadSource(fileDescriptor: listener, queue: DispatchQueue(label: "FakeServer", qos: .userInteractive))
    source.setEventHandler {
      let connection = accept(listener, nil, nil)
      guard connection >= 0 else { return }
      var request = [UInt8](repeating: 0, count: 4096)
      _ = read(connection, &request, request.count)
      let response = "HTTP/1.1 200 OK\r\nContent-Length: \(Self.body.utf8.count)\r\nConnection: close\r\n\r\n\(Self.body)"
      _ = response.withCString { write(connection, $0, strlen($0)) }
      close(connection)
    }
    source.setCancelHandler { [stopped] in
      close(listener)
      stopped.signal()
    }
    source.resume()
  }

  func stop() {
    source.cancel()
    stopped.wait()
  }
}
