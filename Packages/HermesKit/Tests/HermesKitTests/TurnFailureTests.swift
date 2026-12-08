import Foundation
import Testing

@testable import HermesKit

/// A failed turn's card: the reason Hermes gives in `message.complete`, the one action, and the
/// transcript around it.
struct TurnFailureTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    private func failed(_ surface: [String: JSONValue], extra: [String: JSONValue] = [:]) -> JSONValue {
        var payload: [String: JSONValue] = [
            "status": "error", "text": "Hermes's account", "error": "raw detail", "recoverable": true,
            "error_surface": .object(surface),
        ]
        payload.merge(extra) { $1 }
        return .object(payload)
    }

    private func failureOf(_ payload: JSONValue) -> TurnFailure? {
        var state = ThreadState()
        state.sendLocally("Hello")
        state.apply(event("message.start"))
        state.apply(event("message.complete", payload))
        return state.failure
    }

    @Test func anEndedSignInOffersSigningInAgain() throws {
        let failure = try #require(
            failureOf(
                failed([
                    "layer": "auth", "code": "auth", "retryable": false, "provider": "openai-codex",
                    "provider_label": "OpenAI Codex", "auth_kind": "oauth",
                ])))
        #expect(failure.reason == .signIn(apiKey: false, keyName: nil))
        #expect(failure.action(now: now) == .signInAgain)
        #expect(failure.title(now: now) == "The Bot's sign-in to OpenAI Codex has ended.")
        #expect(failure.detail == "raw detail")
    }

    @Test func aTurnedDownKeyOffersUpdatingItAndNamesIt() throws {
        let failure = try #require(
            failureOf(
                failed([
                    "layer": "auth", "code": "auth", "retryable": false, "provider": "openrouter",
                    "auth_kind": "api_key", "api_key_env": "OPENROUTER_API_KEY",
                ])))
        #expect(failure.action(now: now) == .updateKey)
        #expect(
            failure.hint(opensHermes: false) == "Replace OPENROUTER_API_KEY in Hermes on your gateway, then try again.")
        #expect(failure.hint(opensHermes: true) == nil)
    }

    /// An older gateway leaves out `auth_kind`; a provider that only signs in still gets Sign In Again.
    @Test func aSignInOnlyProviderSignsInWithoutAuthKind() throws {
        let failure = try #require(
            failureOf(failed(["layer": "auth", "code": "auth", "retryable": false, "provider": "nous"])))
        #expect(failure.action(now: now) == .signInAgain)
    }

    @Test func outOfCreditOffersTheBillingPageWhenHermesHasOne() throws {
        let link = try #require(
            failureOf(
                failed(
                    ["layer": "billing", "code": "billing", "retryable": false],
                    extra: [
                        "billing": [
                            "provider": "openrouter", "provider_label": "OpenRouter", "model": "x",
                            "billing_url": "https://openrouter.ai/settings/credits", "is_nous": false, "message": "m",
                        ]
                    ])))
        #expect(link.action(now: now) == .openBilling(URL(string: "https://openrouter.ai/settings/credits")!))
        #expect(link.provider == "OpenRouter")
        let noLink = try #require(failureOf(failed(["layer": "billing", "code": "billing", "retryable": false])))
        #expect(noLink.action(now: now) == .switchModel)
        // A link that isn't a web page doesn't open from here.
        let script = try #require(
            failureOf(
                failed(
                    ["layer": "billing", "code": "billing", "retryable": false],
                    extra: ["billing": ["billing_url": "javascript:alert(1)"]])))
        #expect(script.action(now: now) == .switchModel)
    }

    /// A plan's used-up window as Hermes sends it: the billing layer, with a billing block.
    private let planBilling: [String: JSONValue] = [
        "billing": [
            "provider": "anthropic", "provider_label": "Anthropic", "model": "m",
            "billing_url": "https://example.com/billing", "is_nous": false, "message": "m",
        ],
        "failure_reason": "billing",
    ]

    @Test func aLimitWithAResetTriesAgainThen() throws {
        let resets = now.addingTimeInterval(40 * 60)
        let failure = try #require(
            failureOf(
                failed(
                    [
                        "layer": "billing", "code": "usage_window", "retryable": true, "provider_label": "Anthropic",
                        "resets_at": .number(resets.timeIntervalSince1970),
                    ], extra: planBilling)))
        #expect(failure.reason == .limit(resetsAt: resets))
        #expect(failure.action(now: now) == .tryAgainAt(resets))
        #expect(failure.title(now: now)?.hasPrefix("Anthropic's limit is used up until") == true)
        // Once it's passed, a plain Try Again.
        #expect(failure.action(now: resets.addingTimeInterval(1)) == .tryAgain)
        // A monthly window is too far off to wait for here.
        #expect(failure.action(now: resets.addingTimeInterval(-30 * 24 * 3600)) == .switchModel)
    }

    @Test func aPlanLimitsResetComesFromItsUsageLimit() throws {
        let failure = try #require(
            failureOf(
                failed(
                    [
                        "layer": "billing", "code": "usage_window", "retryable": true,
                        "usage_limit": [
                            "gauge_id": "g", "scope": "s", "limit_name": "weekly", "message": "m",
                            "resets_at_ms": .number((now.timeIntervalSince1970 + 600) * 1000), "suggestions": [],
                        ],
                    ], extra: planBilling)))
        #expect(failure.action(now: now) == .tryAgainAt(now.addingTimeInterval(600)))
        let noReset = try #require(
            failureOf(failed(["layer": "billing", "code": "usage_window", "retryable": true], extra: planBilling)))
        #expect(noReset.action(now: now) == .switchModel)
    }

    @Test func aModelThatCantTakeItOffersSwitchingModel() throws {
        let gone = try #require(
            failureOf(
                failed([
                    "layer": "provider", "code": "model_not_found", "retryable": false, "provider_label": "Anthropic",
                    "model": "claude-haiku-4",
                ])))
        #expect(gone.action(now: now) == .switchModel)
        #expect(gone.title(now: now) == "Anthropic doesn't have claude-haiku-4 any more.")
        let long = try #require(
            failureOf(failed(["layer": "provider", "code": "context_overflow", "retryable": false])))
        #expect(long.hint(opensHermes: true) != nil)
    }

    /// Before Hermes 0.23.0 there's no reason: Hermes's own text, and Try Again.
    @Test func anOlderGatewaysFailureShowsItsTextWithTryAgain() throws {
        var state = ThreadState()
        state.sendLocally("Hello")
        state.apply(event("message.complete", ["status": "error", "text": "Error: provider timed out"]))
        let failure = try #require(state.failure)
        #expect(failure.reason == .other)
        #expect(failure.title(now: now) == nil)
        #expect(failure.detail == "Error: provider timed out")
        #expect(failure.action(now: now) == .tryAgain)
        #expect(failure.noticeID == state.items.last?.id)
        #expect(!failure.keepsMessage)
    }

    /// Hermes says the same request would fail again: no Try Again.
    @Test func aFailureHermesWontRetryOffersAnotherModelOrNothing() throws {
        let blocked = try #require(
            failureOf(failed(["layer": "provider", "code": "region_blocked", "retryable": false])))
        #expect(blocked.action(now: now) == .switchModel)
        let disk = try #require(failureOf(failed(["layer": "disk", "code": "disk_full", "retryable": false])))
        #expect(disk.action(now: now) == nil)
        let busy = try #require(failureOf(failed(["layer": "provider", "code": "overloaded", "retryable": true])))
        #expect(busy.action(now: now) == .tryAgain)
    }

    /// The same refusal can be a content filter, so the card doesn't say it's credit.
    @Test func anUnverifiedBillingFailureIsHedged() throws {
        let hedged = try #require(
            failureOf(
                failed(
                    [
                        "layer": "billing", "code": "billing_unverified", "retryable": false,
                        "provider_label": "Anthropic",
                    ],
                    extra: ["billing": ["provider": "anthropic", "unverified": true]])))
        #expect(hedged.title(now: now)?.contains("may") == true)
        let sure = try #require(
            failureOf(
                failed(["layer": "billing", "code": "billing", "retryable": false, "provider_label": "Anthropic"])))
        #expect(sure.title(now: now) == "Anthropic is out of credit for this Bot.")
    }

    @Test func aStoredMessageIsKnownFromThePersistedTurn() throws {
        let failure = try #require(
            failureOf(
                failed(
                    ["layer": "provider", "code": "overloaded", "retryable": true],
                    extra: ["persisted_turn": ["row_ids": [], "complete": false, "user_row_id": 12]])))
        #expect(failure.keepsMessage)
    }

    /// With `partial`, `text` is the reply so far: it stays, and Carry On goes on from it.
    @Test func aReplyCutOffPartwayStaysWithCarryOn() throws {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Frost tonight: cover the"]))
        state.apply(
            event(
                "message.complete",
                [
                    "status": "error", "text": "Frost tonight: cover the", "error": "stopped at its output limit",
                    "partial": true, "error_surface": ["layer": "provider", "code": "truncated", "retryable": true],
                ]))
        #expect(
            state.items.map(\.content) == [
                .assistant("Frost tonight: cover the"), .notice("stopped at its output limit"),
            ])
        #expect(state.failure?.reason == .cutOff)
        #expect(state.failure?.action(now: now) == .carryOn)
    }

    @Test func aPartialReplyThatDidntStreamIsKeptFromItsText() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(
            event(
                "message.complete",
                ["status": "error", "text": "Half a reply", "error": "connection dropped", "partial": true]))
        #expect(state.items.map(\.content) == [.assistant("Half a reply"), .notice("connection dropped")])
        #expect(state.failure?.reason == .cutOff)
    }

    @Test func stoppingAfterTheBotSaidSomethingOffersCarryOn() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Part one"]))
        state.apply(event("message.complete", ["status": "interrupted"]))
        #expect(state.failure?.reason == .stopped)
        #expect(state.failure?.noticeID == state.items.last?.id)

        var quiet = ThreadState()
        quiet.apply(event("message.start"))
        quiet.apply(event("message.complete", ["status": "interrupted"]))
        #expect(quiet.failure == nil)

        // Whoever stopped it is carrying on with it themselves.
        var paused = ThreadState()
        paused.apply(event("message.start"))
        paused.apply(event("message.delta", ["text": "Part one"]))
        paused.apply(event("message.complete", ["status": "interrupted", "paused": true]))
        #expect(paused.failure == nil)
    }

    @Test func theCardGoesWhenTheChatMovesOn() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.complete", ["status": "error", "text": "x"]))
        #expect(state.failure != nil)
        state.apply(event("message.start"))
        #expect(state.failure == nil)

        state.apply(event("message.complete", ["status": "error", "text": "x"]))
        state.sendLocally("Next")
        #expect(state.failure == nil)

        state.apply(event("message.complete", ["status": "error", "text": "x"]))
        #expect(state.trimmed(to: 10).failure == nil)
    }

    @Test func roomFailuresSayWhyInPlainWords() {
        #expect(TurnFailure.roomReason("provider_quota_limit") == "its provider is out of credit or quota.")
        #expect(TurnFailure.roomReason("unknown") == nil)
        #expect(!TurnFailure.roomRetryHelps("provider_auth_or_access"))
        #expect(TurnFailure.roomRetryHelps("provider_rate_limit"))
    }
}

@MainActor
struct TurnFailureActionTests {
    private let history: JSONValue = .array([
        ["role": "user", "text": "First", "row_id": 1], ["role": "assistant", "text": "One", "row_id": 2],
    ])

    private func openThread() async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": history])
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    /// A message Hermes didn't store goes again as it was, without taking anything back.
    @Test func tryAgainSendsYourMessageAgain() async throws {
        let (thread, gateway) = try await openThread()
        thread.send("Second")
        _ = try await gateway.answer(1, method: "prompt.submit", result: [:])
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": "error", "text": "It broke"]))
        #expect(thread.failedMessage?.content == .user("Second"))
        await thread.tryAgainAfterFailure()
        let params = try await gateway.answer(2, method: "prompt.submit", result: [:])
        #expect(params["text"] == "Second")
        #expect(thread.state.failure == nil)
    }

    @Test func carryOnSendsHermesContinueTurn() async throws {
        let (thread, gateway) = try await openThread()
        thread.apply(event("message.start"))
        thread.apply(event("message.delta", ["text": "Half"]))
        thread.apply(event("message.complete", ["status": "interrupted"]))
        #expect(thread.state.failure?.reason == .stopped)
        thread.carryOn()
        let params = try await gateway.answer(1, method: "prompt.submit", result: [:])
        #expect(params["text"] == "continue")
    }

    @Test func aTurnLostInARestartIsListedAndLetGo() async throws {
        let (thread, gateway) = try await openThread()
        thread.adoptQueue(from: [
            "running": false,
            "pending": [
                [
                    "admission_id": "adm-1", "input_id": "in-1", "text": "Turn the lights on", "status": "unknown",
                    "execution_generation": 4,
                ]
            ],
        ])
        #expect(thread.lostTurns == [LostTurn(id: "adm-1", text: "Turn the lights on", generation: 4)])
        let turn = thread.lostTurns[0]
        async let discarded: Void = thread.discard(turn)
        let params = try await gateway.answer(1, method: "prompt.resolve_unknown", result: [:])
        await discarded
        #expect(params == ["session_id": "live-1", "admission_id": "adm-1", "execution_generation": 4])
        #expect(thread.lostTurns.isEmpty)
        // The gateway's list can still have it for a moment.
        thread.adoptQueue(from: [
            "pending": [
                ["admission_id": "adm-1", "input_id": "in-1", "text": "Turn the lights on", "status": "unknown"]
            ]
        ])
        #expect(thread.lostTurns.isEmpty)
    }

    @Test func aReclaimedChatSaysSoAndReconnects() async throws {
        let (thread, _) = try await openThread()
        thread.apply(
            event("session.reclaimed", ["session_id": "live-1", "stored_session_id": "stored-1", "reason": "idle"]))
        #expect(!thread.isAttached)
        #expect(thread.state.items.last?.content == .notice(ChatThread.reclaimedNotice))
    }
}
