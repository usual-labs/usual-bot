import Foundation
import Testing

@testable import HermesKit

struct GlanceTests {
    private func chat(_ id: String, count: Int = 0) -> Glance.Chat {
        Glance.Chat(id: id, name: id.capitalized, tint: "#6E7BFF", isRoom: false, status: "\(id) waits", count: count)
    }

    @Test func theCountIsEveryRowNotEveryChat() {
        let glance = Glance(
            isSignedIn: true, isOnline: true, waiting: [chat("forge", count: 2), chat("scribe", count: 1)],
            working: [chat("ops")])
        #expect(glance.waitingCount == 3)
        #expect(Glance(isSignedIn: true, isOnline: true, working: [chat("ops")]).waitingCount == 0)
        #expect(glance.openLink?.absoluteString == "usualbot://waiting")
        #expect(Glance(isSignedIn: true, isOnline: true, working: [chat("ops")]).openLink == nil)
    }

    @Test func onlyWhatItShowsCountsAsAChange() {
        let first = Glance(isSignedIn: true, isOnline: true, waiting: [chat("forge", count: 1)], updated: .now)
        var later = first
        later.updated = first.updated.addingTimeInterval(60)
        #expect(later.sameContent(as: first))
        #expect(!later.sameContent(as: nil))
        later.isOnline = false
        #expect(!later.sameContent(as: first))
    }

    @Test func aRowOpensItsChatAsANotificationDoes() throws {
        let link = try #require(Glance.link(to: "job-scout"))
        #expect(link.absoluteString == "usualbot://chat/job-scout")
        #expect(link.host() == "chat")
        #expect(link.pathComponents == ["/", "job-scout"])
    }

    @Test func theStoreKeepsTheLastGlanceAndForgetsItWhenCleared() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: "usualbot-glance-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = GlanceStore(directory: root)
        #expect(store.read() == nil)

        // Whole seconds: the file keeps dates to the second.
        let updated = Date(timeIntervalSince1970: 1_800_000_000)
        let glance = Glance(
            isSignedIn: true, isOnline: false, waiting: [chat("forge", count: 2)], working: [chat("ops")],
            updated: updated)
        try store.write(glance)
        #expect(store.read() == glance)

        store.clear()
        #expect(store.read() == nil)
    }
}
