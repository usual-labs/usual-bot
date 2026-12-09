import Foundation
import Testing

@testable import HermesKit

/// The branches a chat and its helpers work in (`session.worktrees`, Hermes 1.0).
@MainActor
struct BranchTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    @Test func aFolderShowsOnceWithEveryoneWhoWorkedThere() {
        let rows = ChatBranch.rows([
            ["path": "/srv/docs-site/", "branch": "feat/index", "repo": "/srv/docs-site"],
            [
                "path": "/srv/docs-site/.worktrees/e2e", "branch": "test/e2e", "repo": "/srv/docs-site",
                "subagent_id": "sa-1", "goal": "Write the e2e test",
            ],
            ["path": "/srv/docs-site", "branch": "feat/index", "repo": "/srv/docs-site", "subagent_id": "sa-2"],
            ["path": "/srv/docs-site/.worktrees/e2e", "repo": "/srv/docs-site", "subagent_id": "sa-1"],
            ["branch": "no-path"],
        ])
        #expect(rows.map(\.path) == ["/srv/docs-site", "/srv/docs-site/.worktrees/e2e"])
        #expect(rows[0].workers.map(\.subagentID) == [nil, "sa-2"])
        #expect(rows[0].workers[0].isChat)
        #expect(rows[1].workers == [ChatBranch.Worker(subagentID: "sa-1", goal: "Write the e2e test")])
        #expect(rows[1].branch == "test/e2e")
        #expect(rows.allSatisfy { $0.repoName == "docs-site" })
    }

    @Test func aDetachedCheckoutHasNoBranch() {
        let rows = ChatBranch.rows([["path": "/srv/api", "branch": .null, "repo": "/srv/api"]])
        #expect(rows.first?.branch == nil)
        #expect(rows.first?.repoName == "api")
    }

    @Test func oneCheckoutIsNotWorthALine() {
        let thread = ChatThread.sample("forge", state: ThreadState())
        thread.branches = ChatBranch.rows([["path": "/srv/a", "repo": "/srv/a"]])
        #expect(!thread.showsBranches)
        thread.branches += ChatBranch.rows([["path": "/srv/b", "repo": "/srv/b", "subagent_id": "x"]])
        #expect(thread.showsBranches)
    }

    @Test func attachingAndAReplysEndReadTheBranches() async throws {
        let gateway = ScriptedGateway()
        gateway.socket.worktrees.withLock {
            $0 = [
                ["path": "/srv/a", "branch": "main", "repo": "/srv/a"],
                ["path": "/srv/a-wt", "branch": "fix", "repo": "/srv/a", "subagent_id": "sa-1", "goal": "Fix"],
            ]
        }
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.branches.count == 2 }
        #expect(thread.showsBranches)
        let reads = gateway.socket.worktreeReads.withLock { $0 }

        // A helper starting and the reply ending together make one read.
        thread.apply(event("message.start"))
        thread.apply(event("subagent.start", ["subagent_id": "sa-2", "goal": "Docs"]))
        thread.apply(event("message.complete", ["status": "complete", "text": "Done"]))
        try await waitUntil { gateway.socket.worktreeReads.withLock { $0 } == reads + 1 }
        await thread.branchCheck?.value
        #expect(gateway.socket.worktreeReads.withLock { $0 } == reads + 1)
        // Nor does anything else a reply sends.
        let last = thread.branchCheck
        thread.apply(event("message.start"))
        thread.apply(event("message.delta", ["text": "Hi"]))
        thread.apply(event("tool.start", ["tool_id": "t", "name": "terminal"]))
        #expect(thread.branchCheck == last)
    }

    @Test func hermesWithoutWorktreesIsNotAskedAgainUntilTheNextAttach() async throws {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.branchesUnsupported }
        #expect(thread.branches.isEmpty)
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": "complete", "text": "Done"]))
        #expect(gateway.socket.worktreeReads.withLock { $0 } == 1)
    }

    @Test func theReadGoesToTheBotsProfile() {
        var canonical = CanonicalProtocol()
        canonical.update("local-1") { $0.profile = "forge" }
        #expect(canonical.routed("session.worktrees", ["session_id": "local-1"])["profile"] == "forge")
    }

    @Test func theDemoShowsTwoBranchesInForge() throws {
        let model = AppModel.demo()
        let forge = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "forge" }))
        #expect(forge.showsBranches)
        #expect(forge.branches.contains { $0.workers.contains { !$0.isChat } })
    }
}
