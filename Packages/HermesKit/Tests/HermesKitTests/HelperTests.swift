import Foundation
import Testing

@testable import HermesKit

/// Helpers (Hermes's subagents): what each one shows, the list a chat reads when it attaches,
/// and Stop and Steer.
@MainActor
struct HelperTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    private func running() -> ThreadState {
        var state = ThreadState()
        state.sendLocally("go")
        return state
    }

    @Test func aHelperKeepsItsModelTimeAndHowItEnded() {
        var state = running()
        state.apply(event("subagent.start", ["subagent_id": "a", "goal": "Read", "model": "claude-haiku-5-5"]))
        state.apply(event("subagent.start", ["subagent_id": "b", "goal": "Write"]))
        #expect(state.live.helpers.first?.model == "claude-haiku-5-5")
        #expect(state.live.helpers.first?.subagentID == "a")
        #expect(state.live.helpers.allSatisfy { $0.startedAt != nil })
        state.apply(event("subagent.complete", ["subagent_id": "a", "status": "completed", "duration_seconds": 42]))
        state.apply(event("subagent.complete", ["subagent_id": "b", "status": "interrupted"]))
        #expect(state.live.helpers.map(\.status) == [.done, .stopped])
        #expect(state.live.helpers.first?.seconds == 42)
        // The finished turn keeps them, with their time, in its fold.
        state.apply(event("message.complete", ["text": "Done", "status": "complete"]))
        let kept = state.items.compactMap { item -> [LiveActivity.Helper]? in
            if case .progress(_, let helpers) = item.content { helpers } else { nil }
        }
        #expect(kept.first?.first?.seconds == 42)
        #expect(kept.first?.last?.status == .stopped)
        #expect(kept.first?.last?.seconds != nil)
    }

    /// A gateway that can't list helpers can't say which still run after Stop: they're taken as
    /// stopped. One that can is asked.
    @Test func afterStopTheListSaysWhichHelpersStillRun() async throws {
        for listed in [false, true] {
            let gateway = ScriptedGateway()
            if listed {
                gateway.socket.helpers.withLock { $0 = [["subagent_id": "b", "goal": "Watch", "status": "running"]] }
            }
            let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
            await channel.start()
            let thread = ChatThread(contactID: "forge", channel: { channel })
            thread.open(knownID: "stored-1", dialect: .legacy)
            _ = try await gateway.answer(
                0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
            try await waitUntilOnMain { thread.isAttached && thread.controlsHelpers == listed }
            thread.state.sendLocally("go")
            thread.apply(event("subagent.start", ["subagent_id": "a", "goal": "Read"]))
            thread.apply(event("subagent.start", ["subagent_id": "b", "goal": "Watch"]))
            thread.apply(event("message.complete", ["status": "interrupted"]))
            if listed {
                try await waitUntilOnMain { thread.state.live.helpers.map(\.id) == ["b"] }
            } else {
                #expect(thread.state.live.helpers.isEmpty)
            }
        }
    }

    @Test func aHelperWithNoIDCantBeControlled() {
        var state = running()
        state.apply(event("subagent.start", ["task_index": 0, "goal": "One"]))
        #expect(state.live.helpers.first?.subagentID == nil)
    }

    @Test func theListBringsBackHelpersAlreadyRunning() {
        var state = running()
        let asked = Date.now
        state.live.adoptHelpers(
            [
                [
                    "subagent_id": "a", "goal": "Read", "status": "running", "model": "m",
                    "started_at": .number(asked.addingTimeInterval(-90).timeIntervalSince1970),
                    "last_tool": "read_file", "accepting_steer": false,
                ],
                ["subagent_id": "b", "goal": "Done already", "status": "completed"],
            ], asked: asked)
        #expect(state.live.helpers.map(\.id) == ["a"])
        let helper = state.live.helpers[0]
        #expect(helper.model == "m")
        #expect(helper.tool == "read_file")
        #expect(helper.acceptsSteer == false)
        #expect(abs((helper.startedAt?.timeIntervalSince(asked) ?? 0) + 90) < 1)
    }

    @Test func theListDropsHelpersThatEndedUnseenButNotOnesNewerThanIt() {
        var state = running()
        let asked = Date.now
        state.live.updateHelper(
            "subagent.start", ["subagent_id": "old", "goal": "Old"], at: asked.addingTimeInterval(-60))
        state.live.updateHelper(
            "subagent.start", ["subagent_id": "new", "goal": "New"], at: asked.addingTimeInterval(1))
        state.live.adoptHelpers([], asked: asked)
        #expect(state.live.helpers.map(\.id) == ["new"])
    }

    @Test func aRowNamesHowManyHelpersWork() {
        #expect(AppModel.helperLine(0) == nil)
        #expect(AppModel.helperLine(1) == "A helper working")
        #expect(AppModel.helperLine(3) == "3 helpers working")
        var state = running()
        state.apply(event("subagent.start", ["subagent_id": "a", "goal": "Read"]))
        state.apply(event("subagent.start", ["subagent_id": "b", "goal": "Write"]))
        #expect(SidebarSummary(state, forABot: false).helpersRunning == 2)
    }

    @Test func attachingReadsTheHelpersAndStopGoesToTheOneHelper() async throws {
        let gateway = ScriptedGateway()
        gateway.socket.helpers.withLock {
            $0 = [["subagent_id": "sa-1", "goal": "Read the logs", "status": "running"]]
        }
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.state.live.helpers.map(\.id) == ["sa-1"] }
        #expect(thread.controlsHelpers)
        #expect(thread.sidebar.helpersRunning == 1)

        thread.stopHelper("sa-1")
        #expect(thread.busyHelpers == ["sa-1"])
        let stop = try await gateway.answer(
            1, method: "subagent.interrupt", result: ["found": true, "subagent_id": "sa-1"])
        #expect(stop["subagent_id"]?.stringValue == "sa-1")
        #expect(stop["session_id"]?.stringValue == "live-1")
        try await waitUntilOnMain { thread.busyHelpers.isEmpty }
        #expect(thread.state.live.helpers.first?.status == .stopped)
    }

    @Test func steerSaysWhenTheHelperCouldntTakeIt() async throws {
        let gateway = ScriptedGateway()
        gateway.socket.helpers.withLock { $0 = [["subagent_id": "sa-1", "goal": "Read", "status": "running"]] }
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { !thread.state.live.helpers.isEmpty }

        thread.steerHelper("sa-1", with: "  only the last hour  ")
        let steer = try await gateway.answer(
            1, method: "subagent.steer", result: ["status": "rejected", "subagent_id": "sa-1", "text": "x"])
        #expect(steer["text"]?.stringValue == "only the last hour")
        try await waitUntilOnMain { thread.busyHelpers.isEmpty }
        #expect(thread.state.live.helpers.first?.steer == nil)
        #expect(
            thread.state.items.contains {
                if case .notice(let text) = $0.content { text.contains("couldn't take your message") } else { false }
            })
    }

    @Test func aGatewayWithoutTheListOffersNoControls() async throws {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        thread.apply(event("subagent.start", ["subagent_id": "sa-1", "goal": "Read"]))
        try await waitUntilOnMain { !thread.state.live.helpers.isEmpty }
        let helper = try #require(thread.state.live.helpers.first)
        #expect(!thread.canControl(helper))
    }

    @Test func helperCallsGoToTheBotsProfile() {
        var canonical = CanonicalProtocol()
        canonical.update("local-1") { $0.profile = "forge" }
        for method in ["subagent.list", "subagent.tail", "subagent.steer", "subagent.interrupt"] {
            #expect(canonical.routed(method, ["session_id": "local-1"])["profile"] == "forge")
        }
    }

    @Test func aStopThatFindsNothingKeepsAHelperHermesStillLists() async throws {
        let gateway = ScriptedGateway()
        gateway.socket.helpers.withLock { $0 = [["subagent_id": "sa-1", "goal": "Read", "status": "running"]] }
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { !thread.state.live.helpers.isEmpty }

        thread.stopHelper("sa-1")
        _ = try await gateway.answer(1, method: "subagent.interrupt", result: ["found": false, "subagent_id": "sa-1"])
        try await waitUntilOnMain { thread.busyHelpers.isEmpty }
        #expect(thread.state.live.helpers.first?.status == .running)
        #expect(
            thread.state.items.last?.content
                == .viewNotice(
                    simple: "A helper is still working, and this chat can't stop it.",
                    advanced: "“Read” is still working, but Hermes can't stop it from this chat."))
    }

    @Test func aStopTheGatewayRefusesNamesNoGoalInTheSimpleView() async throws {
        let gateway = ScriptedGateway()
        gateway.socket.helpers.withLock { $0 = [["subagent_id": "sa-1", "goal": "Read", "status": "running"]] }
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "forge", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { !thread.state.live.helpers.isEmpty }

        thread.stopHelper("sa-1")
        _ = try await gateway.answer(1, method: "subagent.interrupt", error: (4044, "gone"))
        try await waitUntilOnMain { thread.busyHelpers.isEmpty }
        guard case .viewNotice(let simple, let advanced) = thread.state.items.last?.content else {
            Issue.record("No notice: \(String(describing: thread.state.items.last))")
            return
        }
        #expect(simple.hasPrefix("Couldn't stop a helper: "))
        #expect(advanced.hasPrefix("Couldn't stop “Read”: "))
    }

    @Test func stoppingTheReplyKeepsItsHelpersAsStopped() throws {
        let model = AppModel.demo()
        let ops = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "ops" }))
        ops.stop()
        let kept = ops.state.items.compactMap { item -> [LiveActivity.Helper]? in
            if case .progress(_, let helpers) = item.content { helpers } else { nil }
        }
        #expect(kept.last?.map(\.status) == [.stopped, .stopped, .done])
    }

    @Test func theDemoHasTwoHelpersRunningAndOneFinished() throws {
        let model = AppModel.demo()
        let ops = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "ops" }))
        #expect(ops.state.live.helpers.map(\.status) == [.running, .running, .done])
        #expect(ops.controlsHelpers)
        #expect(ops.sidebar.helpersRunning == 2)
    }
}
