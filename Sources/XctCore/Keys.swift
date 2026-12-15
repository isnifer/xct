import Foundation

/// Single key presses on standard input while `xct watch` waits, without Enter; a pipe works too, for tests.
public final class Keys {
  private var saved: termios?
  private let flags: Int32

  public init() {
    flags = fcntl(STDIN_FILENO, F_GETFL)
    _ = fcntl(STDIN_FILENO, F_SETFL, flags | O_NONBLOCK)
    if isatty(STDIN_FILENO) == 1 {
      var settings = termios()
      tcgetattr(STDIN_FILENO, &settings)
      saved = settings
      // Keys arrive one by one and are not echoed; Ctrl-C still interrupts.
      settings.c_lflag &= ~tcflag_t(ICANON | ECHO)
      tcsetattr(STDIN_FILENO, TCSANOW, &settings)
    }
  }

  deinit { restore() }

  public func restore() {
    if var saved { tcsetattr(STDIN_FILENO, TCSANOW, &saved) }
    saved = nil
    _ = fcntl(STDIN_FILENO, F_SETFL, flags)
  }

  /// The next key pressed, if any.
  public func read() -> Character? {
    var byte: UInt8 = 0
    guard Darwin.read(STDIN_FILENO, &byte, 1) == 1 else { return nil }
    return Character(UnicodeScalar(byte))
  }

  /// Drops what was typed while the tests ran.
  public func discard() { while read() != nil {} }
}
