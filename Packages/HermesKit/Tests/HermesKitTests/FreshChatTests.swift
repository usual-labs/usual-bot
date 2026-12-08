import Foundation
import Testing

@testable import HermesKit

@MainActor
struct FreshChatTests {
    private func openChat() -> ChatThread {
        let thread = ChatThread.sample(
            "forge",
            state: ThreadState(
                history: [
                    HistoryMessage(role: "user", text: "Ship the migration", timestamp: 1_000),
                    HistoryMessage(role: "assistant", text: "Shipped.", timestamp: 1_060),
                ],
                running: false))
        thread.storedSessionID = "old-chat"
        thread.queuesOnGateway = true
        return thread
    }

    @Test func startingOverRetiresTheChatAndKeepsItAsAnEarlierOne() async throws {
        let thread = openChat()
        var retired: [String] = []
        var kept: [EarlierChat] = []
        thread.retireChat = { retired.append($0) }
        thread.chatRetired = { earlier, _ in kept.append(earlier) }
        thread.unreadCount = 2
        #expect(thread.offersNewChat)
        #expect(thread.newChatUnavailable(agentName: "Forge") == nil)

        try await thread.startNewChat(agentName: "Forge")

        #expect(retired == ["old-chat"])
        #expect(kept.map(\.id) == ["old-chat"])
        #expect(thread.earlierChats.map(\.id) == ["old-chat"])
        #expect(thread.earlierChats.first?.startedAt == Date(timeIntervalSince1970: 1_000))
        // The new chat starts empty and unread nothing, and opens again from scratch.
        #expect(thread.state.items.isEmpty)
        #expect(thread.unreadCount == 0)
        #expect(!thread.isAttached)
        #expect(thread.storedSessionID == nil && thread.lastSessionID == nil)
    }

    @Test func aGatewayThatRefusesLeavesTheChatAsItWas() async {
        let thread = openChat()
        thread.retireChat = { _ in throw FreshChatError.unsupported }
        await #expect(throws: FreshChatError.unsupported) { try await thread.startNewChat(agentName: "Forge") }
        #expect(thread.state.items.count == 2)
        #expect(thread.earlierChats.isEmpty)
        #expect(thread.isAttached)
        #expect(!thread.isStartingNewChat)
    }

    @Test func notWhileAReplyRunsOrTheBotWaitsOnYou() {
        let thread = openChat()
        thread.retireChat = { _ in }
        thread.state.sendLocally("One more thing")
        #expect(thread.newChatUnavailable(agentName: "Forge") != nil)

        let waiting = openChat()
        waiting.retireChat = { _ in }
        waiting.receive(
            ClarifyPrompt(
                id: "q", sessionID: "sample",
                questions: [.init(id: "a", text: "Which?", choices: ["A", "B"], allowsMultiple: false)]))
        #expect(waiting.newChatUnavailable(agentName: "Forge") != nil)
    }

    @Test func aBotBusyByThenSaysWhyInsteadOfDoingNothing() async {
        let thread = openChat()
        var retired: [String] = []
        thread.retireChat = { retired.append($0) }
        thread.state.sendLocally("One more thing")
        await #expect(throws: FreshChatError.self) { try await thread.startNewChat(agentName: "Forge") }
        #expect(retired.isEmpty)
    }

    @Test func aMessageWrittenWhileItStartsOverWaitsForTheNewChat() async throws {
        let thread = openChat()
        var during: (canSend: Bool, canHold: Bool)?
        thread.retireChat = { _ in during = (thread.canSend, thread.canHold) }
        try await thread.startNewChat(agentName: "Forge")
        #expect(during?.canSend == false)
        #expect(during?.canHold == true)
    }

    @Test func theDashboardDoesntOfferIt() {
        let thread = openChat()
        thread.retireChat = { _ in }
        thread.queuesOnGateway = false
        #expect(!thread.offersNewChat)
    }

    @Test func archivedElsewhereStartsOverHereToo() {
        let thread = openChat()
        var kept: [EarlierChat] = []
        thread.retireChat = { _ in }
        thread.chatRetired = { earlier, _ in kept.append(earlier) }

        thread.apply(GatewayEvent(type: "session.updated", sessionID: "sample", seq: nil, payload: ["unread": false]))
        #expect(kept.isEmpty)

        thread.apply(
            GatewayEvent(
                type: "session.updated", sessionID: "sample", seq: nil,
                payload: ["operation": "sidebar", "archived": true]))
        #expect(kept.map(\.id) == ["old-chat"])
        #expect(thread.state.items.isEmpty)
    }

    @Test func draftsKeepEarlierChatsAcrossLaunches() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "usualbot-drafts-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        let earlier = EarlierChat(id: "old-chat", endedAt: Date(timeIntervalSince1970: 2_000), preview: "Shipped.")
        drafts[earlier: "forge"] = [earlier]

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched[earlier: "forge"] == [earlier])

        // A Bot renamed on the gateway keeps them; one that's gone takes them with it.
        relaunched.move(from: "forge", to: "builder")
        #expect(relaunched[earlier: "builder"] == [earlier])
        relaunched.forget("builder")
        #expect(relaunched[earlier: "builder"].isEmpty)
    }
}
