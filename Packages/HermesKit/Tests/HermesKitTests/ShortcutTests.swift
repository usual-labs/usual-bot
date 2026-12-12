import Foundation
import Testing

@testable import HermesKit

@MainActor
@Suite("Links and Shortcuts")
struct ShortcutTests {
    @Test func aLinkReadsItsTextIntoTheMessageBox() throws {
        let link = AppLink(URL(string: "usualbot://chat/forge?text=Check%20the%20deploy")!)
        #expect(link == .chat("forge", text: "Check the deploy"))
        #expect(AppLink(URL(string: "usualbot://chat/forge?text=%20%20")!) == .chat("forge", text: nil))
        #expect(AppLink(URL(string: "usualbot://new")!) == .newMessage)
        #expect(AppLink(URL(string: "usualbot://waiting")!) == .waiting)
        #expect(AppLink(URL(string: "usualbot://chat")!) == nil)
        // The build's own scheme carries the share extension's link alone.
        #expect(AppLink(URL(string: "dev.usualbot.local://chat/forge")!, ownScheme: "dev.usualbot.local") == nil)
        #expect(AppLink(URL(string: "dev.usualbot.local://share")!, ownScheme: "dev.usualbot.local") == .share)
    }

    @Test func aLinkMadeForAChatReadsBack() throws {
        let url = try #require(AppLink.url(chat: "room:abc-123", text: "Hello & welcome?"))
        #expect(AppLink(url) == .chat("room:abc-123", text: "Hello & welcome?"))
        let long = String(repeating: "a", count: AppLink.textLimit + 50)
        let cut = try #require(AppLink.url(chat: "forge", text: long))
        #expect(AppLink(cut) == .chat("forge", text: String(repeating: "a", count: AppLink.textLimit)))
    }

    @Test func aLinkNeverSendsAndKeepsWhatWasTyped() {
        let model = AppModel.demo()
        let id = model.contacts.first { $0.kind == .agent }!.id
        model.drafts[id] = "Half a thought"
        let before = model.thread(for: model.contacts.first { $0.id == id }!).state.items.count
        model.open(AppLink.url(chat: id, text: "Check the deploy")!)
        #expect(model.requestedContactID == id)
        #expect(model.drafts[id] == "Half a thought\n\nCheck the deploy")
        // The same link again doesn't add it twice.
        model.open(AppLink.url(chat: id, text: "Check the deploy")!)
        #expect(model.drafts[id] == "Half a thought\n\nCheck the deploy")
        #expect(model.thread(for: model.contacts.first { $0.id == id }!).state.items.count == before)
    }

    @Test func waitingOpensTheListOfWhatNeedsYou() {
        let model = AppModel.demo()
        #expect(model.sidebarContacts.contains { $0.activity == .needsYou })
        model.open(URL(string: "usualbot://waiting")!)
        #expect(model.requestedWaiting)
        #expect(model.requestedContactID == nil)
        model.open(URL(string: "usualbot://new")!)
        #expect(model.requestedNewMessage)
    }

    @Test func theAnswerIsTheWordsAfterYourMessage() {
        let ask = AppModel.ShortcutAsk(lastID: 1, sentAt: .now)
        let items = [
            TranscriptItem(id: 0, content: .user("Status?")),
            TranscriptItem(id: 1, content: .assistant("Yesterday's answer")),
            TranscriptItem(id: 2, content: .user("Status?")),
            TranscriptItem(id: 3, content: .activity([])),
            TranscriptItem(id: 4, content: .assistant("All green.")),
            TranscriptItem(id: 5, content: .assistant("Nothing to do.")),
        ]
        #expect(AppModel.answer(to: "Status?", since: ask, in: items, isRunning: true) == .waiting)
        #expect(
            AppModel.answer(to: "Status?", since: ask, in: items, isRunning: false)
                == .answered("All green.\n\nNothing to do."))
    }

    @Test func anEarlierMessageWithTheSameWordsIsntTheAnswer() {
        let ask = AppModel.ShortcutAsk(lastID: 1, sentAt: .now)
        let items = [
            TranscriptItem(id: 0, content: .user("Status?"), date: .now.addingTimeInterval(-3600)),
            TranscriptItem(id: 1, content: .assistant("Yesterday's answer"), date: .now.addingTimeInterval(-3600)),
        ]
        #expect(AppModel.answer(to: "Status?", since: ask, in: items, isRunning: false) == .waiting)
    }

    @Test func aTurnWithNoWordsSaysWhy() {
        let ask = AppModel.ShortcutAsk(lastID: nil, sentAt: .now)
        let items = [
            TranscriptItem(id: 0, content: .user("Deploy")),
            TranscriptItem(id: 1, content: .notice("Stopped")),
        ]
        #expect(AppModel.answer(to: "Deploy", since: ask, in: items, isRunning: false) == .noAnswer("Stopped"))
    }

    @Test func askingTheDemoGetsItsReply() async throws {
        let model = AppModel.demo()
        let bot = try #require(
            model.contacts.first {
                $0.kind == .agent && model.thread(for: $0).canSend && !model.thread(for: $0).state.isRunning
            })
        // The reply's outcome, not its pace or the clock: the limit is wall time, and a full test
        // run shares the main actor, so this took 21 seconds there with no pauses (0.7 alone).
        model.thread(for: bot).demoReplyPace = 0
        let answer = try await model.askFromShortcut("How's it going?", of: bot.id, within: .seconds(120))
        #expect(!answer.isEmpty)
    }

    @Test func theDemoRoomsSayTheyDontTakeMessages() async {
        let model = AppModel.demo()
        guard let room = model.contacts.first(where: { $0.kind != .agent }) else { return }
        await #expect(throws: ShortcutProblem.self) { try await model.sendFromShortcut("Hi", to: room.id) }
    }

    @Test func aLinkOpenedBeforeSignInKeepsItsText() async throws {
        let model = AppModel.demo()
        model.session = .signedOut
        model.open(AppLink.url(chat: "forge", text: "Hi")!)
        #expect(model.pendingPrefills.count == 1)
        #expect(model.drafts["forge"].isEmpty)
    }

    @Test func aShortcutFromTheOtherGatewayIsRefused() throws {
        let model = AppModel.demo()
        #expect(throws: Never.self) { try model.checkShortcutGateway(model.shortcutGatewayID) }
        #expect(throws: Never.self) { try model.checkShortcutGateway(nil) }
        #expect(throws: ShortcutProblem.otherGateway("Home")) { try model.checkShortcutGateway("demo-home") }
        #expect(throws: ShortcutProblem.otherGateway(nil)) { try model.checkShortcutGateway("gone") }
    }

    @Test func aMessageBehindAnUnsentOneSaysSo() {
        let queue = [
            QueuedMessage(id: "a", text: "Earlier", outbox: .failed),
            QueuedMessage(id: "b", text: "From Siri", outbox: .waiting),
        ]
        #expect(AppModel.isBehindUnsent("From Siri", in: queue))
        #expect(!AppModel.isBehindUnsent("From Siri", in: [QueuedMessage(id: "c", text: "From Siri")]))
    }

    @Test func anOldCallAskIsLetGo() {
        let model = AppModel.demo()
        let thread = model.thread(for: model.contacts.first { $0.kind == .agent }!)
        thread.callRequestedAt = .now
        #expect(thread.wantsCall)
        thread.callRequestedAt = .now.addingTimeInterval(-ChatThread.callAskLimit - 1)
        #expect(!thread.wantsCall)
    }
}
