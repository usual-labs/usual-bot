import Foundation
import HermesKit
import Testing

@testable import UsualUI

/// What the pane hands every kept chat must compare equal while what it shows is the same, or
/// each switch draws every kept chat's files and Bot lines again.
@MainActor
struct KeptChatEnvironmentTests {
    @Test func theBotDirectoryChangesOnlyWithTheNamesItGives() {
        var forge = Contact(id: "forge", name: "Forge")
        let before = BotDirectory(contacts: [forge]) { _ in }
        forge.preview = "Shipped."
        #expect(BotDirectory(contacts: [forge]) { _ in } == before)
        forge.name = "Smith"
        #expect(BotDirectory(contacts: [forge]) { _ in } != before)
    }

    @Test func aFileOpenerComparesByWhereItOpensFiles() {
        #expect(FileOpener(place: "viewer") { _ in } == FileOpener(place: "viewer") { _ in })
        #expect(FileOpener(place: "viewer") { _ in } != FileOpener(place: "main window, forge") { _ in })
    }

    /// Their closures are new on every update of the window. Compared, each update changed the
    /// environment of every kept conversation.
    @Test func whatTheWindowHandsDownComparesWithoutItsClosures() {
        #expect(
            ReadMarking(markUnread: { _, _ in }, markRead: { _ in })
                == ReadMarking(markUnread: { _, _ in }, markRead: { _ in }))

        let rooms = RoomEditing(rename: { _, _ in }, delete: { _ in })
        #expect(RoomEditing(rename: { _, _ in }, delete: { _ in }) == rooms)
        #expect(RoomEditing(unavailable: "Offline", rename: { _, _ in }, delete: { _ in }) != rooms)

        func bots(unavailable: String? = nil, taken: Set<String> = ["forge"]) -> BotEditing {
            BotEditing(
                unavailable: unavailable, takenNames: taken, create: { _, _, _ in throw CancellationError() },
                rename: { _, _ in }, setPicture: { _, _ in }, removePicture: { _ in }, hide: { _ in }, delete: { _ in },
                canDelete: { _ in true }, rooms: { _ in [] })
        }
        #expect(bots() == bots())
        #expect(bots().afterRemoving { _ in {} } == bots())
        #expect(bots(unavailable: "Offline") != bots())
        #expect(bots(taken: ["forge", "ops"]) != bots())
    }

    /// Every message reads its chat's contact, so what a conversation is handed changes only
    /// with who the Bot is.
    @Test func aConversationsContactLeavesOutWhatChangesAsTheBotWorks() {
        var ops = Contact(id: "ops", name: "Ops", tint: "#F2A30F")
        let before = ops.inItsConversation
        ops.preview = "Backups verified."
        ops.lastActive = Date(timeIntervalSince1970: 1_800_000_000)
        ops.unreadCount = 2
        ops.isMarkedUnread = true
        ops.activity = .working
        #expect(ops.inItsConversation == before)
        ops.name = "Operations"
        #expect(ops.inItsConversation != before)
        ops.name = "Ops"
        ops.tint = "#6E7BFF"
        #expect(ops.inItsConversation != before)
    }

    @Test func theMenuGoesBackFromTheChatJustOpened() {
        // The body reads history as it will be once the chat shown is visited.
        var history = ChatHistory()
        history.visit("forge")
        var visited = history
        visited.visit("atlas")
        #expect(!history.canGoBack(among: ["forge", "atlas"]))
        #expect(visited.canGoBack(among: ["forge", "atlas"]))
    }
}
