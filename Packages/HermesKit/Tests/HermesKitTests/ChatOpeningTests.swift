import Foundation
import Testing

@testable import HermesKit

/// A slow gateway answers one request at a time, so opening every chat at once left the last ones,
/// and the roster read behind them, past their timeout, and the dropped link opened them all again.
@MainActor
struct ChatOpeningTests {
    private func model(on gateway: ScriptedGateway) async -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        model.channel = channel
        model.link = .online(.legacy)
        return model
    }

    private func agent(_ id: String) -> Contact {
        var contact = Contact(id: id, name: id.capitalized, details: AgentDetails(profile: id))
        contact.chatID = "chat-\(id)"
        return contact
    }

    private func resumes(_ gateway: ScriptedGateway) -> [JSONValue] {
        gateway.socket.sent.filter { $0["method"] == "session.resume" }
    }

    private func answer(_ resume: JSONValue, on gateway: ScriptedGateway, session: String) throws {
        let reply: JSONValue = [
            "jsonrpc": "2.0", "id": resume["id"] ?? .null,
            "result": ["session_id": .string(session), "running": false, "messages": []],
        ]
        gateway.socket.deliver(String(decoding: try JSONEncoder().encode(reply), as: UTF8.self))
    }

    @Test func theChatOnScreenOpensBeforeAFewOthers() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        model.contacts = ["a", "b", "c", "d", "e"].map(agent)
        model.visibleContactID = "e"

        model.attachChats()

        // Alone: the gateway answers in order, so anything sent with it would come first.
        #expect(model.threads.filter { $0.value.isOpening }.map(\.key) == ["e"])
        try await waitUntilOnMain { resumes(gateway).count == 1 }
        try answer(resumes(gateway)[0], on: gateway, session: "live-e")
        try await waitUntilOnMain { resumes(gateway).count == 1 + AppModel.backgroundOpens }
        #expect(model.threads.filter { $0.value.isOpening }.count == AppModel.backgroundOpens)
    }

    @Test func choosingAChatAgainOpensIt() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        model.contacts = ["a", "e"].map(agent)
        // Leaving the app for the notification shade clears the chat on screen; the pane, still
        // there, doesn't ask again when it comes back.
        model.visibleContactID = nil
        model.visibleContactID = "e"

        #expect(model.thread(for: model.contacts[1]).isOpening)
    }

    @Test func anOpenThatEndsLetsTheNextChatStart() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        model.contacts = ["a", "b", "c", "d"].map(agent)

        model.attachChats()
        try await waitUntilOnMain { resumes(gateway).count == AppModel.backgroundOpens }
        try answer(try #require(resumes(gateway).first), on: gateway, session: "live-1")

        try await waitUntilOnMain { resumes(gateway).count == AppModel.backgroundOpens + 1 }
    }

    @Test func aRosterReadThatTimesOutOnAnOpenLinkKeepsIt() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        let channel = try #require(model.channel)

        try await model.refreshRosterKeepingLink(on: channel, timeout: .milliseconds(50))

        #expect(await channel.isOpen)
        #expect(!gateway.socket.isClosed)
    }

    @Test func aRosterReadOnAClosedLinkStillDropsIt() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        let channel = try #require(model.channel)
        await channel.close()

        await #expect(throws: GatewayError.self) {
            try await model.refreshRosterKeepingLink(on: channel, timeout: .milliseconds(50))
        }
    }
}
