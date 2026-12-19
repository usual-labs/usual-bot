import Foundation
import Observation
import Synchronization
import Testing

@testable import HermesKit

/// Leaving the app and coming back sets the chat on screen to none and back (`RootView`'s
/// `isLooking`). That runs on the main thread between macOS switching apps and the window's next
/// frame, so it changes only the chat on screen and leaves what isn't needed for that frame until
/// after it.
@MainActor
struct LookingFlipTests {
    private func model() -> AppModel {
        AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
    }

    private func agent(_ id: String) -> Contact {
        Contact(id: id, name: id.capitalized, details: AgentDetails(profile: id))
    }

    /// Whether `change` changes anything a view reads of `thread`'s being on screen or read.
    private func touches(_ thread: ChatThread, _ change: () -> Void) -> Bool {
        let touched = Mutex(false)
        withObservationTracking {
            _ = thread.isVisible
            _ = thread.lastViewed
            _ = thread.unreadCount
        } onChange: {
            touched.withLock { $0 = true }
        }
        change()
        return touched.withLock { $0 }
    }

    /// Pinned from `main` before the flip was made cheaper: what leaving and coming back reads and
    /// clears.
    @Test func leavingAndComingBackReadsTheChatOnScreenAndClearsItsNotifications() {
        let model = model()
        model.contacts = ["forge", "ops"].map(agent)
        let forge = model.thread(for: model.contacts[0])
        let ops = model.thread(for: model.contacts[1])
        model.visibleContactID = "forge"
        var cleared: [Contact.ID?] = []
        model.alertsCleared = { cleared.append($0) }
        var read: [Contact.ID] = []
        forge.wasRead = { read.append("forge") }
        ops.wasRead = { read.append("ops") }

        model.visibleContactID = nil
        #expect(!forge.isVisible)
        // A reply while you're away.
        forge.unreadCount = 2
        ops.unreadCount = 1
        let leftAt = Date()
        model.visibleContactID = "forge"

        #expect(forge.isVisible)
        #expect(forge.unreadCount == 0)
        #expect((forge.lastViewed ?? .distantPast) >= leftAt)
        #expect(!ops.isVisible)
        #expect(ops.unreadCount == 1)
        #expect(cleared == ["forge"])
        #expect(read == ["forge"])
    }

    @Test func leavingChangesNoChatButTheOneOnScreen() {
        let model = model()
        model.contacts = ["forge", "ops", "scout"].map(agent)
        let threads = model.contacts.map { model.thread(for: $0) }
        model.visibleContactID = "forge"

        #expect(!touches(threads[1]) { model.visibleContactID = nil })
        #expect(!touches(threads[2]) { model.visibleContactID = "forge" })
        #expect(touches(threads[0]) { model.visibleContactID = nil })
    }

    @Test func noChangeWritesNothingAndTellsNoOne() {
        let model = model()
        model.contacts = ["forge", "ops"].map(agent)
        let threads = model.contacts.map { model.thread(for: $0) }
        var cleared: [Contact.ID?] = []
        model.alertsCleared = { cleared.append($0) }
        var later: [@MainActor () -> Void] = []
        model.afterFrame = { later.append($0) }

        #expect(!touches(threads[0]) { model.visibleContactID = nil })
        #expect(!touches(threads[1]) { model.visibleContactID = nil })
        #expect(later.isEmpty)
        #expect(cleared.isEmpty)
    }

    /// Notification Center and the gateway hear of it after the frame that shows it.
    @Test func whatOthersAreToldWaitsForTheFrame() {
        let model = model()
        model.contacts = ["forge"].map(agent)
        let forge = model.thread(for: model.contacts[0])
        var cleared: [Contact.ID?] = []
        model.alertsCleared = { cleared.append($0) }
        var later: [@MainActor () -> Void] = []
        model.afterFrame = { later.append($0) }
        forge.unreadCount = 3

        model.visibleContactID = "forge"
        // The chat's own state is what the frame draws.
        #expect(forge.isVisible)
        #expect(forge.unreadCount == 0)
        #expect(cleared.isEmpty)

        for work in later { work() }
        #expect(cleared == ["forge"])
    }
}

extension LookingFlipTests {
    /// Coming back asks for the chat on screen and for the window: the gateway hears once.
    @Test func comingBackTellsTheGatewayOnceAfterTheFrame() {
        let model = model()
        model.contacts = ["forge"].map(agent)
        _ = model.thread(for: model.contacts[0])
        var later: [@MainActor () -> Void] = []
        model.afterFrame = { later.append($0) }
        let before = model.focusReports

        model.visibleContactID = "forge"
        model.setWindowFocused(true)
        #expect(model.focusReports == before)

        while !later.isEmpty { later.removeFirst()() }
        #expect(model.focusReports == before + 1)
    }
}
