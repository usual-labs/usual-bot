import Foundation
import Testing

@testable import HermesKit

@MainActor
struct ApprovalTests {
    private func request(_ params: JSONValue) -> JSONValue {
        ["id": "srq-1", "method": "approval", "params": params]
    }

    private let command: JSONValue = [
        "session_id": "live-1", "command": "git push -u origin main", "description": "Push to a remote",
        "choices": ["once", "session", "always", "deny"],
    ]

    private let folder: JSONValue = [
        "session_id": "live-1", "kind": "access", "path": "/home/hermes/site", "access": "read_write",
        "risk": "It could change any file here.", "choices": ["once", "always", "deny"],
    ]

    /// Opens a thread on the dashboard dialect with `open` waiting.
    private func openThread(waiting open: JSONValue) async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume",
            result: [
                "session_id": "live-1", "running": true, "messages": .array([]), "open_requests": .array([open]),
            ])
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    @Test func aFolderCardReadsItsPathAndTakesAReason() throws {
        let approval = try #require(ApprovalPrompt(ServerRequest(id: "srq-1", method: "approval", params: folder)))
        #expect(approval.kind == .folder(readWrite: true))
        #expect(approval.command == "/home/hermes/site")
        #expect(approval.description == "It could change any file here.")
        #expect(approval.takesReason)
    }

    @Test func aCommandCardTakesNoReason() throws {
        let approval = try #require(ApprovalPrompt(ServerRequest(id: "srq-1", method: "approval", params: command)))
        #expect(approval.kind == .command)
        #expect(!approval.takesReason)
    }

    @Test func aDeniedFolderTellsTheBotWhy() async throws {
        let (thread, gateway) = try await openThread(waiting: request(folder))
        let approval = try #require(thread.approvals.first)
        thread.answer(approval, with: .deny, reason: "  Use the copy in /tmp instead.  ")
        try await waitUntil { gateway.socket.sent.count == 2 }
        let result: JSONValue = ["choice": "deny", "reason": "Use the copy in /tmp instead."]
        #expect(gateway.socket.sent[1] == ["jsonrpc": "2.0", "id": "srq-1", "result": result])
        #expect(
            thread.state.items.last?.content
                == .notice("You denied “/home/hermes/site”: Use the copy in /tmp instead."))
    }

    @Test func aCommandsDenyLeavesTheReasonOut() async throws {
        let (thread, gateway) = try await openThread(waiting: request(command))
        let approval = try #require(thread.approvals.first)
        thread.answer(approval, with: .deny, reason: "Not now")
        try await waitUntil { gateway.socket.sent.count == 2 }
        #expect(gateway.socket.sent[1] == ["jsonrpc": "2.0", "id": "srq-1", "result": ["choice": "deny"]])
    }

    @Test func allowingInThisChatIsShownUntilHidden() async throws {
        let (thread, _) = try await openThread(waiting: request(command))
        let approval = try #require(thread.approvals.first)
        thread.answer(approval, with: .session)
        #expect(thread.allowedInChat == ["git push -u origin main"])
        thread.hideAllowedInChat()
        #expect(thread.allowedInChat.isEmpty)
    }

    @Test func allowingOnceShowsNoLine() async throws {
        let (thread, _) = try await openThread(waiting: request(command))
        thread.answer(try #require(thread.approvals.first), with: .once)
        #expect(thread.allowedInChat.isEmpty)
    }
}
