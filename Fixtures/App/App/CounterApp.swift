import SwiftUI

@main struct CounterApp: App {
  @State private var count = 0
  @State private var greeting: String?
  @AppStorage("signedIn") private var signedIn = false

  var body: some Scene {
    WindowGroup {
      VStack {
        Text("\(count)").accessibilityIdentifier("count")
        Button("Add") { count += 1 }.accessibilityIdentifier("add")
        Text(signedIn ? "Signed in" : "Signed out").accessibilityIdentifier("status")
        Button(signedIn ? "Sign out" : "Sign in") { signedIn.toggle() }.accessibilityIdentifier("signInOut")
        if let greeting { Text(greeting).accessibilityIdentifier("greeting") }
      }
      .task {
        guard let server = UserDefaults.standard.string(forKey: "serverURL"), let url = URL(string: server) else { return }
        guard let (data, _) = try? await URLSession.shared.data(from: url) else { greeting = "unreachable"; return }
        greeting = String(decoding: data, as: UTF8.self)
      }
    }
  }
}
