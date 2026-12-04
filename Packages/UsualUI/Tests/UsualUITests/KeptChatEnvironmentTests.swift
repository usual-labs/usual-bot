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
