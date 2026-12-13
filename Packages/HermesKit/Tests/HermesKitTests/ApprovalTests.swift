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

    @Test func aFolderCardReadsItsPath() throws {
        let approval = try #require(ApprovalPrompt(ServerRequest(id: "srq-1", method: "approval", params: folder)))
        #expect(approval.kind == .folder(readWrite: true))
        #expect(approval.command == "/home/hermes/site")
        #expect(approval.description == "It could change any file here.")
    }

    @Test func aCommandCardIsACommand() throws {
        let approval = try #require(ApprovalPrompt(ServerRequest(id: "srq-1", method: "approval", params: command)))
        #expect(approval.kind == .command)
    }

    @Test func allowingInThisChatIsShownUntilHiddenAndStaysListed() async throws {
        let (thread, _) = try await openThread(waiting: request(command))
        let approval = try #require(thread.approvals.first)
        thread.answer(approval, with: .session)
        #expect(thread.allowedInChat == ["git push -u origin main"])
        #expect(!thread.hidesAllowedLine)
        thread.hideAllowedInChat()
        #expect(thread.hidesAllowedLine)
        // Hiding the line doesn't take it off the list of what you allowed.
        #expect(thread.allowedInChat == ["git push -u origin main"])
    }

    @Test func allowingOnceShowsNoLine() async throws {
        let (thread, _) = try await openThread(waiting: request(command))
        thread.answer(try #require(thread.approvals.first), with: .once)
        #expect(thread.allowedInChat.isEmpty)
    }
}
