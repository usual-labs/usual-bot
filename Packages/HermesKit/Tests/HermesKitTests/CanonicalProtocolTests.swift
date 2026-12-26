import Foundation
import Testing

@testable import HermesKit

/// The bookkeeping and translation for the canonical session protocol, without a socket.
struct CanonicalProtocolTests {
    private func attached(_ session: String = "local-1", profile: String = "scout") -> CanonicalProtocol {
        var canonical = CanonicalProtocol()
        canonical.absorbSnapshot(
            [
                "session_id": .string(session), "execution_generation": 4, "revision": 7,
                "subscription_id": "sub-1", "replay_epoch": "e1", "last_sequence": 20,
            ], profile: profile)
        return canonical
    }

    private func frame(_ type: String, seq: Int? = nil, epoch: String = "e1", _ payload: JSONValue = [:]) -> JSONValue {
        var params: [String: JSONValue] = ["type": .string(type), "session_id": "local-1", "payload": payload]
        if let seq {
            params["seq"] = .number(Double(seq))
            params["replay_epoch"] = .string(epoch)
        }
        return .object(params)
    }

    private func events(_ inbound: [CanonicalProtocol.Inbound]) -> [GatewayEvent] {
        inbound.compactMap { if case .event(let event) = $0 { event } else { nil } }
    }

    @Test func callsAboutASessionCarryItsProfile() {
        let canonical = attached()
        #expect(
            canonical.routed("prompt.submit", ["session_id": "local-1", "text": "Hi"])
                == ["session_id": "local-1", "text": "Hi", "profile": "scout"])
        // A session card's answer names its session inside `owner`.
        #expect(
            canonical.routed("connection.respond", ["owner": ["type": "session", "session_id": "local-1"]])["profile"]
                == "scout")
        // Methods with closed keys, and sessions it hasn't attached, are left alone.
        #expect(canonical.routed("connectors.list", ["session_id": "local-1"]) == ["session_id": "local-1"])
        #expect(canonical.routed("prompt.submit", ["session_id": "local-9"]) == ["session_id": "local-9"])
        #expect(
            canonical.routed("prompt.submit", ["session_id": "local-1", "profile": "ops"])
                == ["session_id": "local-1", "profile": "ops"])
    }

    @Test func fencesOnlyMoveForward() {
        var canonical = attached()
        canonical.absorbFences(["revision": 9, "execution_generation": 5], session: "local-1")
        // An exact retry's receipt replays its original, older numbers.
        canonical.absorbFences(["revision": 8, "execution_generation": 3], session: "local-1")
        #expect(canonical.session("local-1")?.revision == 9)
        #expect(canonical.session("local-1")?.generation == 5)
        // Every frame of a turn names its generation.
        _ = canonical.inbound(
            ["type": "message.start", "session_id": "local-1", "execution_generation": 6, "payload": [:]])
        #expect(canonical.session("local-1")?.generation == 6)
    }

    @Test func framesTheSnapshotAlreadyHasAreDropped() {
        var canonical = attached()
        #expect(canonical.inbound(frame("message.delta", seq: 20, ["text": "old"])).isEmpty)
        #expect(events(canonical.inbound(frame("message.delta", seq: 21, ["text": "new"]))).count == 1)
        #expect(canonical.inbound(frame("message.delta", seq: 21, ["text": "new"])).isEmpty)
        // New numbering after the gateway's replay ring started over.
        #expect(events(canonical.inbound(frame("message.delta", seq: 1, epoch: "e2", ["text": "again"]))).count == 1)
        #expect(canonical.session("local-1")?.replayEpoch == "e2")
    }

    @Test func approvalEventsBecomeRequestsAndTheirAnswersCalls() throws {
        var canonical = attached()
        let inbound = canonical.inbound(
            frame(
                "approval.request",
                [
                    "kind": "approval", "prompt_id": "p1", "execution_generation": 4, "command": "rm -rf build",
                    "description": "delete in root path", "choices": ["once", "deny", "session", "always"],
                ]))
        guard case .request(let request) = try #require(inbound.first) else {
            Issue.record("Expected a request")
            return
        }
        let approval = try #require(ApprovalPrompt(request))
        #expect(approval.id == "p1")
        #expect(approval.sessionID == "local-1")
        #expect(approval.command == "rm -rf build")
        #expect(approval.choices == [.once, .deny, .session, .always])

        let answered = canonical.answer("p1", result: ["choice": "once"])
        let answer = try #require(answered)
        #expect(answer.method == "approval.respond")
        #expect(
            answer.params == ["session_id": "local-1", "execution_generation": 4, "prompt_id": "p1", "choice": "once"])
        // Answered once only; a request the gateway sent as one is answered as a response.
        #expect(canonical.answer("p1", result: ["choice": "once"]) == nil)
        #expect(canonical.answer("srq-1", result: ["value": ""]) == nil)
    }

    @Test func questionsAreAskedOneAtATimeAndSkippedWithAnEmptyAnswer() throws {
        var canonical = attached()
        let inbound = canonical.inbound(
            frame(
                "clarify.request",
                [
                    "kind": "clarify", "prompt_id": "q1", "execution_generation": 4, "question": "Which pets?",
                    "choices": ["Cats (Recommended)", "Dogs"], "multi_select": true,
                ]))
        guard case .request(let request) = try #require(inbound.first) else {
            Issue.record("Expected a request")
            return
        }
        let prompt = try #require(ClarifyPrompt(request))
        #expect(prompt.questions.map(\.id) == ["q1"])
        #expect(prompt.questions[0].allowsMultiple)

        let reply = canonical.answer(
            "q1", result: ["answers": ["q1": #"["Cats (Recommended)","Dogs"]"#], "outcome": "submitted"])
        let answered = try #require(reply)
        #expect(answered.method == "clarify.respond")
        #expect(answered.params["answer"] == #"["Cats (Recommended)","Dogs"]"#)

        _ = canonical.inbound(
            frame(
                "clarify.request", ["kind": "clarify", "prompt_id": "q2", "execution_generation": 4, "question": "?"]))
        #expect(canonical.answer("q2", result: ["outcome": "cancelled"])?.params["answer"] == "")
    }

    @Test func aSettledPromptIsWithdrawn() {
        var canonical = attached()
        _ = canonical.inbound(
            frame("approval.request", ["kind": "approval", "prompt_id": "p1", "execution_generation": 4]))
        let withdrawn = events(
            canonical.inbound(frame("approval.settled", ["prompt_id": "p1", "execution_generation": 4])))
        #expect(withdrawn.map(\.type) == ["request.cancel"])
        #expect(withdrawn.first?.payload == ["id": "p1", "reason": "resolved"])
        #expect(canonical.answer("p1", result: ["choice": "once"]) == nil)
    }

    @Test func eventsTakeTheLegacyShape() {
        var canonical = attached()
        // The end of one stretch of streamed text.
        #expect(
            events(canonical.inbound(frame("message.delta", ["text": .null]))).map(\.type) == ["message.interim"])
        // A queued message taken back ran no turn.
        #expect(canonical.inbound(frame("message.complete", ["text": "", "outcome": "cancelled"])).isEmpty)
        #expect(
            events(canonical.inbound(frame("message.complete", ["text": "Done", "status": "complete"]))).count == 1)

        let failed = events(
            canonical.inbound(
                frame("tool.complete", ["tool_id": "t1", "is_error": true, "result": #"{"error": "no such file"}"#])))
        #expect(failed.first?.payload["result"]?["error"] == "no such file")
        let plain = events(
            canonical.inbound(frame("tool.complete", ["tool_id": "t2", "is_error": true, "result": "Timed out"])))
        #expect(plain.first?.payload["result"] == ["error": "Timed out"])
        let worked = events(
            canonical.inbound(
                frame(
                    "tool.complete",
                    ["tool_id": "t3", "is_error": false, "result": #"{"output": "ok", "error": null}"#])))
        #expect(worked.first?.payload["result"] == ["output": "ok", "error": .null])
    }

    @Test func aSnapshotTakesTheLegacyShape() {
        var canonical = CanonicalProtocol()
        let result: JSONValue = [
            "session_id": "local-1", "running": true, "replay_epoch": "e1", "last_sequence": 3,
            "messages": [["role": "user", "content": "raw"]],
            "display_messages": [
                [
                    "role": "user", "text": "Plan my week", "row_id": 5,
                    "display_metadata": ["submission_id": "in-1"],
                ]
            ],
            "pending": [["admission_id": "a1", "status": "started", "input_id": "in-1", "text": "Plan my week"]],
            "prompts": [
                [
                    "kind": "approval", "prompt_id": "p1", "execution_generation": 2, "command": "ls",
                    "choices": ["once", "deny"],
                ]
            ],
            "open_requests": [["id": "srq-1", "method": "sudo", "params": ["session_id": "local-1"]]],
        ]
        canonical.absorbSnapshot(result, profile: "scout")
        let legacy = canonical.legacySnapshot(result, replySoFar: "Monday: ")
        #expect(legacy["messages"] == result["display_messages"])
        #expect(
            CanonicalProtocol.rows(legacy["open_requests"]).compactMap { $0["id"]?.stringValue } == ["srq-1", "p1"])
        // The running prompt is stored already, so only the reply so far is new.
        #expect(legacy["inflight"] == ["user": "", "assistant": "Monday: "])
        #expect(canonical.answer("p1", result: ["choice": "deny"])?.method == "approval.respond")
    }

    /// Recorded from Hermes 0.22.7: attaching while a Bot answers another Bot's message. Hermes
    /// stores the message before the turn starts, and the admission carries no submission id.
    @Test func aRunningTurnHermesStartedIsntShownAsYours() {
        let message = "Message from 🤖 Researcher (@scout): Hi Nova."
        let result: JSONValue = [
            "session_id": "local-1", "running": true, "replay_epoch": "e1", "last_sequence": 15,
            "display_messages": [
                [
                    "role": "user", "text": .string(message), "row_id": 1, "display_kind": "internal_notification",
                    "display_metadata": ["gateway_input_owner": "o-1"],
                ]
            ],
            "pending": [["admission_id": "a1", "status": "started", "input_id": "bot:9f", "text": .string(message)]],
        ]
        var canonical = CanonicalProtocol()
        canonical.absorbSnapshot(result, profile: "nova")
        let legacy = canonical.legacySnapshot(result, replySoFar: "Got it")
        #expect(legacy["inflight"] == ["user": "", "assistant": "Got it"])
    }

    /// A hidden admission whose prompt is not stored yet: the inflight turn must carry the kind,
    /// or the chat paints the trigger as a user bubble.
    @Test func aHiddenAdmissionKeepsItsKindWhileThePromptIsUnstored() {
        let trigger = "[Demo background event 001]"
        let result: JSONValue = [
            "session_id": "local-1", "running": true, "replay_epoch": "e1", "last_sequence": 3,
            "display_messages": [
                ["role": "user", "text": "Hi", "row_id": 1],
                ["role": "assistant", "text": "Hello", "row_id": 2],
            ],
            "pending": [
                [
                    "admission_id": "a1", "status": "started", "input_id": "demo-001",
                    "text": .string(trigger), "display_kind": "hidden",
                ]
            ],
        ]
        var canonical = CanonicalProtocol()
        canonical.absorbSnapshot(result, profile: "scout")
        let inflight = canonical.legacySnapshot(result, replySoFar: "On it")["inflight"]
        #expect(inflight?["user"] == .string(trigger))
        #expect(inflight?["display_kind"] == "hidden")
        #expect(inflight?["assistant"] == "On it")
    }

    /// Sending the same words again still shows the new message while Hermes hasn't stored it.
    @Test func aRepeatedMessageOfYoursIsStillShownWhileRunning() {
        let result: JSONValue = [
            "session_id": "local-1", "running": true, "replay_epoch": "e1", "last_sequence": 3,
            "display_messages": [
                ["role": "user", "text": "ok", "row_id": 1, "display_metadata": ["submission_id": "in-1"]]
            ],
            "pending": [["admission_id": "a2", "status": "started", "input_id": "in-2", "text": "ok"]],
        ]
        var canonical = CanonicalProtocol()
        canonical.absorbSnapshot(result, profile: "nova")
        #expect(canonical.legacySnapshot(result, replySoFar: nil)["inflight"] == ["user": "ok", "assistant": ""])
    }

    @Test func theReplySoFarIsReadFromReplayFrames() {
        let frames: JSONValue = [
            ["type": "message.delta", "admission_id": "a0", "payload": ["text": "Earlier turn"]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "Mon"]],
            ["type": "tool.start", "admission_id": "a1", "payload": ["name": "calendar"]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": .null]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "day"]],
        ]
        #expect(CanonicalProtocol.replyText(in: frames, admission: "a1") == "Monday")
    }

    /// Hermes stores what a Bot says before its tools run, so a snapshot taken then holds "On it"
    /// as a row; the replay frames hold it too, and showing both left it twice until the reply ended.
    @Test func theReplySoFarLeavesOutWhatTheSnapshotHolds() {
        let snapshot: JSONValue = [
            "pending": [["admission_id": "a1", "status": "started", "input_id": "in-2", "text": "Check it"]],
            "display_messages": [
                ["role": "user", "text": "Earlier", "row_id": 1, "display_metadata": ["submission_id": "in-1"]],
                ["role": "assistant", "text": "On it.", "row_id": 2],
                ["role": "user", "text": "Check it", "row_id": 3, "display_metadata": ["submission_id": "in-2"]],
                ["role": "assistant", "text": "On it.", "row_id": 4],
            ],
        ]
        let frames: JSONValue = [
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "On "]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "it."]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": .null]],
            ["type": "tool.start", "admission_id": "a1", "payload": ["name": "search"]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "Found it"]],
        ]
        #expect(CanonicalProtocol.replyText(in: frames, admission: "a1", storedIn: snapshot) == "Found it")
        // Said again in the same turn, but stored once: the second is still new.
        let again: JSONValue = [
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "On it."]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": .null]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "On it."]],
        ]
        #expect(CanonicalProtocol.replyText(in: again, admission: "a1", storedIn: snapshot) == "On it.")
        // Before the prompt is stored, an earlier turn's same words aren't this one's.
        let unstored: JSONValue = [
            "pending": [["admission_id": "a1", "status": "started", "input_id": "in-3", "text": "And this"]],
            "display_messages": snapshot["display_messages"] ?? [],
        ]
        #expect(CanonicalProtocol.replyText(in: frames, admission: "a1", storedIn: unstored) == "On it.Found it")
    }

    /// The window starts mid-line of a stretch already stored whole: that tail does not match the
    /// stored text, so it used to be glued in front of the current stretch.
    @Test func aPartialEarlierStretchIsDroppedWhenTheSnapshotHoldsTheLine() {
        let snapshot: JSONValue = [
            "pending": [["admission_id": "a1", "status": "started", "input_id": "in-2", "text": "Check it"]],
            "display_messages": [
                ["role": "user", "text": "Check it", "row_id": 1, "display_metadata": ["submission_id": "in-2"]],
                ["role": "assistant", "text": "Checking…", "row_id": 2],
            ],
        ]
        let frames: JSONValue = [
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "cking…"]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": .null]],
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "Found it"]],
        ]
        #expect(CanonicalProtocol.replyText(in: frames, admission: "a1", storedIn: snapshot) == "Found it")
        // The current stretch is unfinished, so a window that holds only its tail keeps that tail.
        let tail: JSONValue = [
            ["type": "message.delta", "admission_id": "a1", "payload": ["text": "Found it"]]
        ]
        #expect(CanonicalProtocol.replyText(in: tail, admission: "a1", storedIn: snapshot) == "Found it")
    }

    /// Asked after the attach's snapshot was taken, so only the replay frames have them.
    @Test func promptsStillWaitingAreReadFromReplayFrames() {
        let frames: JSONValue = [
            ["type": "approval.request", "payload": ["kind": "approval", "prompt_id": "p1", "command": "ls"]],
            ["type": "approval.settled", "payload": ["prompt_id": "p1"]],
            ["type": "clarify.request", "payload": ["kind": "clarify", "prompt_id": "q1", "question": "?"]],
        ]
        #expect(CanonicalProtocol.waitingPrompts(in: frames).map { $0["prompt_id"] } == ["q1"])
    }

    @Test func modelSwitchesTakeTheLegacyShape() {
        #expect(CanonicalProtocol.modelPick("gpt-6 --provider openai --session")! == ("gpt-6", "openai"))
        #expect(CanonicalProtocol.modelPick("gpt-6")! == ("gpt-6", nil))
        #expect(CanonicalProtocol.modelPick("two words --session") == nil)

        #expect(
            CanonicalProtocol.legacyModelResult([
                "status": "confirmation_required", "confirm": "t1", "confirm_message": "It costs more.",
            ]) == ["confirm_required": true, "confirm_message": "It costs more."])
        #expect(CanonicalProtocol.legacyModelResult(["status": "deferred"]) == ["deferred": true])
        #expect(
            CanonicalProtocol.legacyModelResult(["operation": "model", "warnings": ["No vision."]])
                == ["warning": "No vision."])
    }

    @Test func refusalsAreInWords() {
        #expect(
            CanonicalRefusal(code: 4001, reason: "queue_full", message: "queue_full", detail: nil).gatewayError
                == .rpc(code: 4001, message: "Too many messages are waiting. Try again in a moment."))
        #expect(
            CanonicalRefusal(
                code: 4001, reason: "unsupported_command", message: "unsupported_command", detail: "Try /help"
            )
            .gatewayError == .rpc(code: 4001, message: "Try /help"))
        // Connector refusals keep the gateway's own message.
        #expect(
            CanonicalRefusal(
                code: 4000, reason: "INVALID_PARAMS", message: "Connector parameters are invalid.", detail: nil
            )
            .gatewayError == .rpc(code: 4000, message: "Connector parameters are invalid."))
    }
}
