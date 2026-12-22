import Foundation
import Testing

@testable import HermesKit

/// The share sheet's list of Bots: its order, what it holds, and the item it hands the app.
struct ShareRankingTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let contacts = ["atlas", "forge", "tutor", "ledger"].map { Contact(id: $0, name: $0.capitalized) }

    private func days(_ count: Double) -> Date { now.addingTimeInterval(-count * 24 * 3600) }

    @Test func theChatsYouMessageMostComeFirstAndTheRestKeepTheirOrder() {
        var ranking = ShareRanking()
        ranking.record("tutor", at: days(3))
        ranking.record("tutor", at: days(2))
        ranking.record("ledger", at: days(1))
        #expect(ranking.ordered(contacts, at: now).map(\.id) == ["tutor", "ledger", "atlas", "forge"])
    }

    @Test func oldMessagesCountForLessThanNewOnes() {
        var ranking = ShareRanking()
        // Three messages six weeks ago are worth less than one yesterday.
        for _ in 0..<3 { ranking.record("forge", at: days(42)) }
        ranking.record("atlas", at: days(1))
        #expect(ranking.ordered(contacts, at: now).map(\.id).prefix(2) == ["atlas", "forge"])
    }

    @Test func aChatMessagedLongAgoIsForgotten() {
        var ranking = ShareRanking()
        ranking.record("forge", at: days(120))
        ranking.record("atlas", at: now)
        #expect(ranking.entries["forge"] == nil)
        #expect(ranking.ordered(contacts, at: now).map(\.id) == ["atlas", "forge", "tutor", "ledger"])
    }
}

struct ShareTargetsTests {
    @Test func itKeepsOnlyWhatThePickerAndTheSendNeed() {
        let forge = Contact(
            id: "forge", name: "Forge", tint: "#6E7BFF", preview: "Needs your OK", lastActive: .now, unreadCount: 3,
            isPinned: true, chatID: "stored-1",
            details: AgentDetails(profile: "forge", description: "Writes code", model: "claude-sonnet-5-5"),
            picture: Contact.Picture(revision: 2, isPhoto: true))
        let targets = ShareTargets(key: "k1", gateway: testGateway, contacts: [forge])
        let kept = targets.contacts[0]
        #expect(kept.name == "Forge" && kept.tint == "#6E7BFF" && kept.isPinned && kept.chatID == "stored-1")
        #expect(kept.details == AgentDetails(profile: "forge"))
        #expect(kept.preview == nil && kept.lastActive == nil && kept.unreadCount == 0 && kept.picture == nil)
    }

    @Test func aSuggestionPicksItsChatOnlyOnItsOwnGateway() {
        let forge = Contact(id: "forge", name: "Forge")
        let room = Contact(id: "room:r1", name: "Launch", kind: .room(memberIDs: ["forge"]))
        let targets = ShareTargets(key: "k1", gateway: testGateway, contacts: [forge, room])
        #expect(targets.conversationID(for: room) == "k1/room:r1")
        #expect(targets.contact(forConversation: "k1/room:r1") == targets.contacts[1])
        #expect(targets.contact(forConversation: "k1/forge")?.id == "forge")
        #expect(targets.contact(forConversation: "k2/forge") == nil)
        #expect(targets.contact(forConversation: "k1/gone") == nil)
        #expect(targets.contact(forConversation: nil) == nil)
    }

    @Test func theNoteGoesBeforeWhatWasShared() {
        #expect(
            SharedContent.message(note: "  For the launch post ", "https://example.com")
                == "For the launch post\n\nhttps://example.com")
        #expect(SharedContent.message(note: " ", "https://example.com") == "https://example.com")
        #expect(SharedContent.message(note: "Just this", "") == "Just this")
    }

    @Test func anItemKeepsTheChatTheShareSheetPicked() throws {
        let folder = ShareFolder()
        defer { folder.remove() }
        var content = SharedContent()
        content.addText("https://example.com/post")
        let target = SharedItem.Target(contactID: "forge", name: "Forge", gateway: "k1", shows: true)
        let item = try folder.container.add(content, note: "Worth a read", target: target)
        #expect(item.text == "Worth a read\n\nhttps://example.com/post")
        #expect(folder.container.items() == [item])
        #expect(folder.container.items().first?.target == target)
    }

    @Test func theListIsKeptInTheFolderUntilTakenAway() throws {
        let folder = ShareFolder()
        defer { folder.remove() }
        let container = folder.container
        #expect(container.targets() == nil)
        let targets = ShareTargets(key: "k1", gateway: testGateway, contacts: [Contact(id: "forge", name: "Forge")])
        try container.saveTargets(targets)
        #expect(container.targets() == targets)
        container.removeTargets()
        #expect(container.targets() == nil)
    }

    @Test func tooLargeOrOnlyReachedThroughTheAppGoesToTheApp() throws {
        let folder = ShareFolder()
        defer { folder.remove() }
        let forge = Contact(id: "forge", name: "Forge")
        let room = Contact(id: "room:r1", name: "Launch", kind: .room(memberIDs: ["forge"]))
        let plain = ShareTargets(key: "k1", gateway: testGateway, contacts: [forge, room])
        let tailnet = ShareTargets(key: "k1", gateway: testGateway, contacts: [forge], onlyTheAppReaches: true)
        let big = try folder.file("clip.mov", Data(count: ShareSender.fileLimit + 1))
        let small = try folder.file("notes.txt", Data("x".utf8))

        #expect(ShareSender.handOffReason(to: forge, files: [big.url], targets: plain)?.isEmpty == false)
        #expect(ShareSender.handOffReason(to: forge, files: [], targets: tailnet)?.isEmpty == false)
        #if os(iOS)
            #expect(ShareSender.handOffReason(to: forge, files: [small.url], targets: plain) == nil)
            #expect(ShareSender.handOffReason(to: room, files: [], targets: plain) == nil)
        #else
            // The Mac's extension never sends: the app does, without coming forward.
            #expect(ShareSender.handOffReason(to: forge, files: [small.url], targets: plain) == "")
            #expect(!ShareSender.opensApp(for: "", targets: plain))
        #endif
    }
}

@MainActor
struct ShareTargetsPublishingTests {
    private let hermes = Contact(id: "hermes", name: "Hermes", preview: "A private reply", chatID: "stored-1")
    private let scout = Contact(id: "scout", name: "Scout")
    private let room = Contact(id: "room:r1", name: "Launch room", kind: .room(memberIDs: ["hermes"]))

    private func model(_ folder: ShareFolder) async throws -> AppModel {
        let store = MemoryTokenStore()
        try store.save(
            TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let model = AppModel(
            tokenStore: store, http: ScriptedHTTP { _ in (200, "{}") }, defaults: defaults,
            cache: OfflineCache(directory: folder.root.appending(path: "cache")), share: folder.container,
            makeSocket: { _ in FakeSocket() })
        model.setForeground(false)
        await model.restore()
        model.contacts = [hermes, scout, room]
        return model
    }

    @Test func aMessageMovesItsChatToTheTopOfTheShareSheetAndIsSuggested() async throws {
        let folder = ShareFolder()
        defer { folder.remove() }
        let model = try await model(folder)
        var suggested: [String] = []
        model.messageSent = { _, conversation in suggested.append(conversation) }

        model.publishShareTargets()
        let first = try #require(folder.container.targets())
        #expect(first.key == ShareTargets.key(for: testGateway))
        #expect(first.gateway == testGateway)
        #expect(Set(first.contacts.map(\.id)) == ["hermes", "scout", "room:r1"])
        #expect(first.contacts.allSatisfy { $0.preview == nil })

        model.noteSent(to: "room:r1")
        #expect(folder.container.targets()?.contacts.first?.id == "room:r1")
        #expect(suggested == [first.key + "/room:r1"])

        // The built-in Tailscale only matters for a tailnet address, which the test gateway is.
        model.reachesGatewayOnlyInApp = true
        #expect(folder.container.targets()?.onlyTheAppReaches == true)

        // Signing out takes the list, and the suggestions, away.
        var forgotten: [String] = []
        model.shareSuggestionsForgotten = { forgotten.append($0) }
        model.signOut()
        #expect(folder.container.targets() == nil)
        #expect(forgotten == [first.key])
    }

    /// The demo's made-up Bots stay out of the system's suggestions, even with the shared folder.
    @Test func theDemoSuggestsNothingToTheShareSheet() throws {
        let folder = ShareFolder()
        defer { folder.remove() }
        let demo = AppModel.demo(share: folder.container)
        var suggested: [String] = []
        demo.messageSent = { _, conversation in suggested.append(conversation) }
        let bot = try #require(demo.sidebarContacts.first { $0.kind == .agent })
        demo.noteSent(to: bot.id)
        #expect(suggested.isEmpty)
    }
}
