import Foundation
import Testing

@testable import HermesKit

@MainActor
struct VoiceLiveTests {
    private func service(_ http: ScriptedHTTP) -> VoiceLiveService {
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        return VoiceLiveService(auth: { auth })
    }

    @Test func statusSaysWhetherGPTLiveCanStart() async throws {
        let http = ScriptedHTTP { _ in
            (
                200,
                #"{"ok":true,"mode":"chained","available":false,"reason":"no OpenAI API key","model":"gpt-live-1","voice":"marin"}"#
            )
        }
        let status = try await service(http).status(profile: "ops")
        #expect(
            status
                == VoiceLiveStatus(
                    mode: "chained", available: false, reason: "no OpenAI API key", model: "gpt-live-1", voice: "marin")
        )
        #expect(http.requests.first?.url?.path == "/api/audio/voice-live/status")
        #expect(http.requests.first?.url?.query == "profile=ops")
    }

    /// Hermes 1.0.6 describes the mode's engine at the top level and every engine in `engines`:
    /// a Bot in `chained` mode can still run GPT-Live when you choose it.
    @Test func statusReadsGPTLivesOwnRowWhenTheGatewayListsEngines() async throws {
        let http = ScriptedHTTP { _ in
            (
                200,
                #"{"ok":true,"selected":"chained","mode":"chained","available":false,"reason":null,"model":"","voice":"","greeting":false,"engines":{"gpt-live":{"available":true,"reason":null,"model":"gpt-live-1.1-codex","voice":"juniper","nous_login":null},"grok-live":{"available":false,"reason":"no xAI key"}}}"#
            )
        }
        let status = try await service(http).status(profile: "ops")
        #expect(
            status == VoiceLiveStatus(mode: "chained", available: true, model: "gpt-live-1.1-codex", voice: "juniper"))
    }

    /// Another engine's row in a shape this app doesn't know leaves GPT-Live's row readable.
    @Test func anotherEnginesOddRowDoesntHideGPTLives() async throws {
        let http = ScriptedHTTP { _ in
            (
                200,
                #"{"ok":true,"mode":"chained","available":false,"engines":{"gemini-live":{"reason":"off"},"grok-live":"later","gpt-live":{"available":true,"model":"gpt-live-1.1-codex"}}}"#
            )
        }
        let status = try await service(http).status(profile: "ops")
        #expect(status == VoiceLiveStatus(mode: "chained", available: true, model: "gpt-live-1.1-codex"))
    }

    @Test func statusSaysTheGatewaysReasonGPTLiveCantStart() async throws {
        let http = ScriptedHTTP { _ in
            (
                200,
                #"{"ok":true,"selected":"gpt-live","mode":"gpt-live","available":true,"model":"x","voice":"y","engines":{"gpt-live":{"available":false,"reason":"Sign in with ChatGPT (hermes auth add openai-codex)","model":"gpt-live-1.1","voice":"cedar"}}}"#
            )
        }
        let status = try await service(http).status(profile: "ops")
        #expect(!status.available)
        #expect(status.reason == "Sign in with ChatGPT (hermes auth add openai-codex)")
        #expect(status.mode == "gpt-live")
    }

    @Test func theOfferIsExchangedForTheAnswer() async throws {
        let http = ScriptedHTTP { _ in
            (200, #"{"ok":true,"session":{"id":"sess_1"},"transport":{"type":"webrtc","sdp":"v=0 answer\r\n"}}"#)
        }
        let answer = try await service(http).answer(offer: "v=0 offer\r\n", history: [], profile: "ops")
        #expect(answer == VoiceLiveAnswer(sdp: "v=0 answer\r\n"))
        let request = try #require(http.requests.first)
        #expect(request.httpMethod == "POST")
        let body = try JSONDecoder().decode(JSONValue.self, from: request.httpBody ?? Data())
        // Byte-exact, trailing CRLF included: the vendor's SDP parser needs it.
        #expect(body["sdp"] == "v=0 offer\r\n")
        #expect(body["history"] == [])
        #expect(body["engine"] == "gpt-live")
    }

    /// A call on a ChatGPT subscription names its dialect; one on Nous credits carries the id to end it with.
    @Test func theAnswerCarriesTheDialectTheGreetingAndTheRelease() async throws {
        let http = ScriptedHTTP { _ in
            (
                200,
                #"{"ok":true,"engine":"gpt-live","greeting":" Hi, what's up? ","protocol":"frameless_bidi","release_id":"rel_1","session":{"id":"rtc_1"},"transport":{"type":"webrtc","sdp":"v=0\r\n"}}"#
            )
        }
        let answer = try await service(http).answer(offer: "v=0\r\n", history: [], profile: "ops")
        #expect(
            answer
                == VoiceLiveAnswer(
                    sdp: "v=0\r\n", wireProtocol: "frameless_bidi", greeting: "Hi, what's up?", releaseID: "rel_1"))
    }

    @Test func aReleaseEndsTheSessionOnItsProfile() async throws {
        let http = ScriptedHTTP { _ in (200, #"{"ok":true,"outcome":"closed"}"#) }
        await service(http).release("rel_1", profile: "ops")
        let request = try #require(http.requests.first)
        #expect(request.url?.path == "/api/audio/voice-live/release")
        #expect(request.url?.query == "profile=ops")
        let body = try JSONDecoder().decode(JSONValue.self, from: request.httpBody ?? Data())
        #expect(body == ["engine": "gpt-live", "release_id": "rel_1"])
    }

    @Test func historyIsTheLatestTextTurnsOldestFirst() {
        let thread = ChatThread.sample(
            "ops",
            state: ThreadState(
                history: [
                    HistoryMessage(role: "user", text: "How are the servers?"),
                    HistoryMessage(role: "tool", name: "terminal", context: "uptime"),
                    HistoryMessage(role: "assistant", text: "All   healthy."),
                ], running: false))
        #expect(
            thread.liveHistory() == [
                [
                    "type": "message", "role": "user",
                    "content": [["type": "input_text", "text": "How are the servers?"]],
                ],
                [
                    "type": "message", "role": "assistant",
                    "content": [["type": "output_text", "text": "All healthy."]],
                ],
            ])
        #expect(
            thread.liveHistory(maxMessages: 1) == [
                ["type": "message", "role": "assistant", "content": [["type": "output_text", "text": "All healthy."]]]
            ])
    }

    @Test func aDelegationIsAVoiceLiveTurn() async throws {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "ops", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.isAttached }

        async let sent: Void = thread.delegate("check the backups", spokenContext: "User: check the backups")
        let params = try await gateway.answer(1, method: "prompt.submit", result: ["status": "streaming"])
        await sent
        #expect(
            params == [
                "session_id": "live-1", "text": "check the backups", "surface": "voice-live",
                "voice_context": "User: check the backups",
            ])
        #expect(thread.state.items.map(\.content) == [.user("check the backups")])
    }

    /// A call's words ask Hermes for a short, speakable reply; the chat keeps them as said.
    @Test func aSpokenSendIsAVoiceTurn() async throws {
        let (thread, gateway) = try await openLegacy()
        thread.send("What's on this week?", spoken: true)
        let params = try await gateway.answer(1, method: "prompt.submit", result: ["status": "streaming"])
        #expect(params == ["session_id": "live-1", "text": "What's on this week?", "voice_turn": true])
        #expect(thread.state.items.map(\.content) == [.user("What's on this week?")])
    }

    @Test func aPlainSendIsNoVoiceTurn() async throws {
        let (thread, gateway) = try await openLegacy()
        thread.send("What's on this week?")
        let params = try await gateway.answer(1, method: "prompt.submit", result: ["status": "streaming"])
        #expect(params == ["session_id": "live-1", "text": "What's on this week?"])
        #expect(thread.state.items.map(\.content) == [.user("What's on this week?")])
    }

    /// Words that land mid-reply steer it, as typed: Hermes takes no `voice_turn` there.
    @Test func aSpokenSendWhileAReplyRunsSteersAsTyped() async throws {
        let (thread, gateway) = try await openLegacy(running: true)
        thread.send("Also the weekend", spoken: true)
        let params = try await gateway.answer(1, method: "session.steer", result: ["status": "queued"])
        #expect(params == ["session_id": "live-1", "text": "Also the weekend"])
    }

    private func openLegacy(running: Bool = false) async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "ops", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        let resumed: JSONValue = ["session_id": "live-1", "running": .bool(running), "messages": .array([])]
        _ = try await gateway.answer(0, method: "session.resume", result: resumed)
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }
}
