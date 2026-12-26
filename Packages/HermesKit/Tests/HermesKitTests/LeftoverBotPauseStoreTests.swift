import Foundation
import Testing

@testable import HermesKit

@MainActor
struct LeftoverBotPauseStoreTests {
    /// A store from a build that paused Bots still loads, and the leftover key goes.
    @Test func anOlderBuildsPauseKeyIsDroppedOnLaunch() {
        let defaults = UserDefaults(suiteName: "LeftoverBotPause-\(UUID().uuidString)")!
        let key = "botPauses-https://hermes.example.com"
        defaults.set(Data("not-json".utf8), forKey: key)
        _ = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        #expect(defaults.data(forKey: key) == nil)
    }
}
