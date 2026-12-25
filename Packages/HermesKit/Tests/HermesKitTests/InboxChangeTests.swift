import Foundation
import Testing

@testable import HermesKit

/// A `sessions.changed` that names which chats moved asks the Inbox only for those Bots,
/// and a burst of changes within the Inbox's delay costs one read per named Bot.
@MainActor
struct InboxChangeTests {
    private let bots = ["atlas", "ops", "tutor"]

    private func serve(_ socket: FakeSocket) -> Task<Void, Never> {
        socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"replay_epoch":"e"}}}"#)
        return Task.detached {
            var seen = 0
            while !Task.isCancelled {
                let sent = socket.sent
                for frame in sent[seen...] where frame["method"] != nil {
                    let result: JSONValue
                    switch frame["method"]?.stringValue {
                    case "profiles.list":
                        result = [
                            "profiles": .array(
                                self.bots.map { name in
                                    [
                                        "name": .string(name),
                                        "canonical_session": ["id": .string("chat-\(name)")],
                                    ]
                                })
                        ]
                    case "groups.list": result = ["rooms": []]
                    case "inbox.list": result = ["items": []]
                    default: result = [:]
                    }
                    let reply: JSONValue = ["jsonrpc": "2.0", "id": frame["id"] ?? .null, "result": result]
                    socket.deliver(String(decoding: try! JSONEncoder().encode(reply), as: UTF8.self))
                }
                seen = sent.count
                // sleep-ok: the fake socket has no signal for a new frame
                try? await Task.sleep(for: .milliseconds(5))
            }
        }
    }

    private func signedIn() async throws -> (AppModel, FakeSocket, Task<Void, Never>) {
        let store = MemoryTokenStore()
        try store.save(
            TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "basic",
                userID: "u1"), for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let socket = FakeSocket()
        let http = ScriptedHTTP { _ in (200, #"{"ticket":"t1"}"#) }
        let model = AppModel(
            tokenStore: store, http: http, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in socket })
        let server = serve(socket)
        await model.restore()
        try await waitUntilOnMain { model.contacts.filter { $0.kind == .agent }.count == self.bots.count }
        try await waitUntilOnMain {
            self.inboxLists(socket).count >= self.bots.count && model.inboxRead == nil && !model.inbox.isReading
        }
        return (model, socket, server)
    }

    private func inboxLists(_ socket: FakeSocket) -> [JSONValue] {
        socket.sent.filter { $0["method"]?.stringValue == "inbox.list" }
    }

    private func profiles(of lists: [JSONValue]) -> [String] {
        lists.compactMap { $0["params"]?["profile"]?.stringValue }
    }

    private func named(_ profile: String, session: String) -> String {
        #"{"jsonrpc":"2.0","method":"event","params":{"type":"sessions.changed","payload":{"profiles":["\#(profile)"],"changes":[{"profile":"\#(profile)","seq":2,"session_ids":["\#(session)"]}]}}}"#
    }

    @Test func aChangeNamingOneBotReadsOnlyThatBotsInbox() async throws {
        let (model, socket, server) = try await signedIn()
        defer {
            server.cancel()
            model.signOut()
        }
        let before = inboxLists(socket).count
        #expect(before == bots.count)
        socket.deliver(named("ops", session: "cron-7"))
        try await waitUntilOnMain { model.inbox.isReading || self.inboxLists(socket).count > before }
        try await waitUntilOnMain {
            model.inboxRead == nil && !model.inbox.isReading && self.inboxLists(socket).count > before
        }
        let added = Array(inboxLists(socket).dropFirst(before))
        #expect(added.count <= 1)
        #expect(profiles(of: added) == ["ops"])
    }

    @Test func changesWithinTheDelayReadEachNamedBotOnce() async throws {
        let (model, socket, server) = try await signedIn()
        defer {
            server.cancel()
            model.signOut()
        }
        let before = inboxLists(socket).count
        socket.deliver(named("ops", session: "cron-7"))
        socket.deliver(named("atlas", session: "cron-8"))
        socket.deliver(named("ops", session: "cron-9"))
        try await waitUntilOnMain { model.inbox.isReading || self.inboxLists(socket).count > before }
        try await waitUntilOnMain {
            model.inboxRead == nil && !model.inbox.isReading && self.inboxLists(socket).count > before
        }
        let added = Array(inboxLists(socket).dropFirst(before))
        #expect(Set(profiles(of: added)) == ["atlas", "ops"])
        #expect(added.count == 2)
    }

    @Test func aChangeNamingABotTheAppDoesNotListReadsNothing() async throws {
        let (model, socket, server) = try await signedIn()
        defer {
            server.cancel()
            model.signOut()
        }
        let before = inboxLists(socket).count
        socket.deliver(named("ghost", session: "cron-7"))
        try await waitUntilOnMain { model.inboxRead != nil }
        try await waitUntilOnMain { model.inboxRead == nil && !model.inbox.isReading }
        #expect(inboxLists(socket).count == before)
    }

    @Test func anUnnamedChangeStillReadsEveryBotOnceForABurst() async throws {
        let (model, socket, server) = try await signedIn()
        defer {
            server.cancel()
            model.signOut()
        }
        let before = inboxLists(socket).count
        let empty =
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"sessions.changed","payload":{}}}"#
        socket.deliver(empty)
        socket.deliver(empty)
        socket.deliver(empty)
        try await waitUntilOnMain { model.inbox.isReading || self.inboxLists(socket).count > before }
        try await waitUntilOnMain {
            model.inboxRead == nil && !model.inbox.isReading && self.inboxLists(socket).count > before
        }
        let added = Array(inboxLists(socket).dropFirst(before))
        #expect(added.count == bots.count)
        #expect(Set(profiles(of: added)) == Set(bots))
    }
}
