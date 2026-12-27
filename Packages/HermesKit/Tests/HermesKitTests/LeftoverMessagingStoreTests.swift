import Foundation
import Testing

@testable import HermesKit

@MainActor
struct LeftoverMessagingStoreTests {
    /// A store from a build with Messaging apps still loads, and the requests Deny hid go.
    @Test func anOlderBuildsDeniedRequestsAreDroppedOnLaunch() {
        let defaults = UserDefaults(suiteName: "LeftoverMessaging-\(UUID().uuidString)")!
        let key = "messaging.denied.https://hermes.example.com"
        defaults.set(["telegram/ABC123"], forKey: key)
        defaults.set(Data("not-a-list".utf8), forKey: "messaging.denied.demo")
        _ = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        #expect(defaults.object(forKey: key) == nil)
        #expect(defaults.object(forKey: "messaging.denied.demo") == nil)
    }
}
