import Foundation
import Testing

@testable import HermesKit

/// What a chat's row says and when it was last active, between roster refreshes.
@MainActor
struct SidebarPreviewTests {
    private let rosterTime = Date(timeIntervalSince1970: 1_700_000_000)

    private func model(history: [HistoryMessage]) -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.contacts = [Contact(id: "atlas", name: "Atlas", preview: "From the roster", lastActive: rosterTime)]
        model.threads["atlas"] = ChatThread.sample("atlas", state: ThreadState(history: history, running: false))
        return model
    }

    private func message(_ role: String, _ text: String, minutesAfterRoster minutes: Double) -> HistoryMessage {
        HistoryMessage(
            role: role, text: text, timestamp: rosterTime.addingTimeInterval(minutes * 60).timeIntervalSince1970)
    }

    @Test func aChatShowsWhatYouSentUntilTheRosterCatchesUp() throws {
        let model = model(history: [message("assistant", "An older reply", minutesAfterRoster: -5)])
        #expect(model.sidebarContacts.first?.preview == "From the roster")
        #expect(model.sidebarContacts.first?.lastActive == rosterTime)

        model.threads["atlas"]?.state.sendLocally("Book the café for Friday")
        let row = try #require(model.sidebarContacts.first)
        #expect(row.preview == "Book the café for Friday")
        #expect(try #require(row.lastActive) > rosterTime)
    }

    @Test func aReplyNewerThanTheRosterBecomesThePreviewAsPlainText() {
        let model = model(history: [
            message("user", "Is it booked?", minutesAfterRoster: 1),
            message("assistant", "**Done**: the café is booked.\nMEDIA:/tmp/receipt.png", minutesAfterRoster: 2),
            HistoryMessage(
                role: "tool", name: "terminal", context: "ls", timestamp: rosterTime.timeIntervalSince1970 + 180),
        ])
        let row = model.sidebarContacts.first
        #expect(row?.preview == "Done: the café is booked.")
        #expect(row?.lastActive == rosterTime.addingTimeInterval(120))
    }

    @Test func theRosterWinsWhenItHeardOfSomethingNewer() {
        // Another device chatted since this one loaded the chat.
        let model = model(history: [message("assistant", "Old news", minutesAfterRoster: -1)])
        #expect(model.sidebarContacts.first?.preview == "From the roster")
        #expect(model.sidebarContacts.first?.lastActive == rosterTime)
    }

    /// Hermes's preview of a message sent while the Bot worked: the marker the model reads, cut at 80.
    private let steerPreview =
        "[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at t..."

    @Test func aMessageSentWhileItWorkedShowsYourWordsNotTheMarker() {
        let model = model(history: [message("assistant", "Working on it", minutesAfterRoster: -2)])
        model.threads["atlas"]?.state.steerLocally("pr looks good")
        // The roster heard of the tool calls after it, so it's newer than the message.
        model.contacts[0].preview = Contact.plainPreview(steerPreview)
        model.contacts[0].lastActive = .now.addingTimeInterval(60)
        #expect(model.sidebarContacts.first?.preview == "pr looks good")
    }

    /// The roster's preview of a chat whose newest row is a background command's notice.
    private let processPreview = "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: ..."

    @Test func simpleShowsTheNewestMessageOverABackgroundCommandsNotice() {
        let model = model(history: [message("assistant", "Backups verified.", minutesAfterRoster: -2)])
        model.contacts[0].preview = Contact.plainPreview(processPreview)
        #expect(model.contacts[0].preview == "Background command finished")

        model.isAdvancedView = true
        #expect(model.sidebarContacts.first?.preview == "Background command finished")
        model.isAdvancedView = false
        let row = model.sidebarContacts.first
        #expect(row?.preview == "Backups verified.")
        // The row keeps its time, so it doesn't move in the list.
        #expect(row?.lastActive == rosterTime)
        // Helpers finishing, the same.
        model.contacts[0].preview = Contact.plainPreview("[ASYNC DELEGATION COMPLETE — t1]\nA background subagent")
        #expect(GatewayTurn.isWorkPreview(model.contacts[0].preview ?? ""))
        #expect(model.sidebarContacts.first?.preview == "Backups verified.")
    }

    @Test func simpleNeverShowsABackgroundCommandsNoticeForAChatNotOpenedHere() {
        let model = model(history: [])
        model.threads["atlas"] = nil
        model.contacts[0].preview = Contact.plainPreview(processPreview)
        model.contacts[0].details = AgentDetails(profile: "atlas", description: "Keeps the backups")

        model.isAdvancedView = true
        #expect(model.sidebarContacts.first?.preview == "Background command finished")
        model.isAdvancedView = false
        // What a silent reply shows: the Bot's description, at the roster's time.
        let row = model.sidebarContacts.first
        #expect(row?.preview == "Keeps the backups")
        #expect(row?.lastActive == rosterTime)
        // Opened, but no message read yet: the same.
        model.threads["atlas"] = ChatThread.sample("atlas", state: ThreadState(history: [], running: false))
        #expect(model.sidebarContacts.first?.preview == "Keeps the backups")
        // No description: nothing.
        model.threads["atlas"] = nil
        model.contacts[0].details = nil
        #expect(model.sidebarContacts.first?.preview == nil)
    }

    @Test func withoutTheChatAMessageSentWhileItWorkedSaysSo() {
        #expect(Contact.plainPreview(steerPreview) == GatewayTurn.steerPreview)
    }
}
