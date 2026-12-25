import Foundation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct AllBotsVoiceTests {
    private func auth(_ http: ScriptedHTTP) -> AuthSession {
        AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
    }

    private func bot(_ profile: String, _ name: String? = nil) -> AllBotsVoice.Bot {
        AllBotsVoice.Bot(profile: profile, name: name ?? profile.capitalized)
    }

    private func store(_ http: ScriptedHTTP, bots: [AllBotsVoice.Bot], main: String = "default") -> AllBotsVoice {
        let session = auth(http)
        let voice = AllBotsVoice(auth: { session }, isOnline: { true })
        voice.setBots(bots, main: main)
        return voice
    }

    private func twelve() -> [AllBotsVoice.Bot] {
        (1...12).map { bot("bot-\($0)", "Bot \($0)") }
    }

    /// GET `/api/config` answers from `files`; a PUT records and can refuse.
    private func http(files: [String: String], refuse: [String: (Int, String)] = [:], traffic: Traffic? = nil)
        -> ScriptedHTTP
    {
        ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if request.httpMethod == "PUT" {
                if let traffic {
                    let now = traffic.inflight.withLock { value -> Int in
                        value += 1
                        return value
                    }
                    traffic.peak.withLock { $0 = max($0, now) }
                    await Task.yield()
                    traffic.inflight.withLock { $0 -= 1 }
                }
                if let refused = refuse[profile] { return refused }
                return (200, #"{"ok":true}"#)
            }
            return (200, files[profile] ?? "{}")
        }
    }

    private final class Traffic: Sendable {
        let inflight = Mutex(0)
        let peak = Mutex(0)
    }

    private func edge(_ voice: String? = nil) -> String {
        if let voice { return #"{"tts":{"provider":"edge","edge":{"voice":"\#(voice)"}}}"# }
        return "{}"
    }

    @Test func absentAndExplicitDefaultsAreTheSameVoice() async {
        let files = [
            "default": "{}",
            "ops": #"{"tts":{"provider":"edge","edge":{"voice":"en-US-AriaNeural"}}}"#,
        ]
        let voice = store(http(files: files), bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await voice.refresh()
        #expect(voice.spoken == AllBotsVoice.Spoken(provider: "edge", voice: "en-US-AriaNeural"))
        #expect(voice.voiceDiffers.isEmpty)
        #expect(voice.dictation == .automatic)
    }

    @Test func aThreeOfTwelveSplitNamesTheThree() async {
        var files: [String: String] = [:]
        for index in 1...12 {
            files["bot-\(index)"] =
                index <= 3 ? edge("en-GB-SoniaNeural") : edge("en-US-AriaNeural")
        }
        let voice = store(http(files: files), bots: twelve(), main: "bot-12")
        await voice.refresh()
        #expect(voice.spoken?.voice == "en-US-AriaNeural")
        #expect(voice.voiceDiffers.map(\.name) == ["Bot 1", "Bot 2", "Bot 3"])
    }

    @Test func aTieTakesTheMainBotsVoice() async {
        let files = [
            "default": edge("en-US-AriaNeural"),
            "ops": edge("en-US-AriaNeural"),
            "atlas": edge("en-GB-SoniaNeural"),
            "ledger": edge("en-GB-SoniaNeural"),
        ]
        let voice = store(
            http(files: files),
            bots: [bot("atlas", "Atlas"), bot("ledger", "Ledger"), bot("default", "Hermes"), bot("ops", "Ops")])
        await voice.refresh()
        #expect(voice.spoken?.voice == "en-US-AriaNeural")
        #expect(Set(voice.voiceDiffers.map(\.name)) == ["Atlas", "Ledger"])
    }

    @Test func aFailedReadIsUnknownNotDifferent() async {
        let http = ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if profile == "ledger" { return (500, #"{"detail":"no"}"#) }
            return (200, "{}")
        }
        let voice = store(
            http, bots: [bot("default", "Hermes"), bot("ledger", "Ledger"), bot("ops", "Ops")])
        await voice.refresh()
        #expect(voice.voiceDiffers.isEmpty)
        #expect(voice.unread.map(\.name) == ["Ledger"])
        #expect(voice.spoken?.voice == "en-US-AriaNeural")
    }

    @Test func choosingAVoicePutsOnlyToBotsThatDifferOneAtATime() async throws {
        var files: [String: String] = [:]
        for index in 1...12 {
            files["bot-\(index)"] = (index == 2 || index == 3) ? edge("en-US-JennyNeural") : edge()
        }
        files["ops team"] = edge()
        let traffic = Traffic()
        let http = http(files: files, traffic: traffic)
        var bots = twelve()
        bots[0] = bot("ops team", "Ops Team")
        let voice = store(http, bots: bots, main: "bot-12")
        await voice.refresh()
        await voice.setVoice("en-US-JennyNeural")
        let puts = http.requests.filter { $0.httpMethod == "PUT" }
        #expect(puts.count == 10)
        #expect(traffic.peak.withLock { $0 } == 1)
        #expect(puts.contains { $0.url?.query == "profile=ops%20team" })
        #expect(!puts.contains { $0.url?.query == "profile=bot-2" || $0.url?.query == "profile=bot-3" })
        let body = try JSONDecoder().decode(JSONValue.self, from: try #require(puts.first?.httpBody))
        #expect(body["config"] == ["tts": ["provider": "edge", "edge": ["voice": "en-US-JennyNeural"]]])
        #expect(body["config"]?["stt"] == nil)
    }

    @Test func elevenLabsWritesVoiceId() async throws {
        let files = [
            "default": #"{"tts":{"provider":"elevenlabs","elevenlabs":{"voice_id":"pNInz6obpgDQGcFmaJgB"}}}"#,
            "ops": #"{"tts":{"provider":"elevenlabs","elevenlabs":{"voice_id":"other"}}}"#,
        ]
        let http = http(files: files)
        let voice = store(http, bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await voice.refresh()
        await voice.setVoice("pNInz6obpgDQGcFmaJgB")
        let put = try #require(http.requests.last { $0.httpMethod == "PUT" })
        let body = try JSONDecoder().decode(JSONValue.self, from: try #require(put.httpBody))
        #expect(put.url?.query == "profile=ops")
        #expect(
            body["config"]
                == ["tts": ["provider": "elevenlabs", "elevenlabs": ["voice_id": "pNInz6obpgDQGcFmaJgB"]]])
    }

    @Test func aGatewayProviderWritesSttToEveryBot() async throws {
        let files = ["default": "{}", "ops": "{}", "atlas": "{}"]
        let http = http(files: files)
        let voice = store(
            http, bots: [bot("default", "Hermes"), bot("ops", "Ops"), bot("atlas", "Atlas")])
        await voice.refresh()
        #expect(voice.offersAutomaticDictation)
        await voice.setDictationProvider("groq")
        let puts = http.requests.filter { $0.httpMethod == "PUT" }
        #expect(puts.count == 3)
        let body = try JSONDecoder().decode(JSONValue.self, from: try #require(puts.first?.httpBody))
        #expect(body["config"] == ["stt": ["provider": "groq"]])
        #expect(voice.dictation == .provider("groq"))
        #expect(!voice.offersAutomaticDictation)
    }

    @Test func onDeviceAndAutomaticSendNoPut() async {
        let http = http(files: ["default": "{}", "ops": "{}"])
        let voice = store(http, bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await voice.refresh()
        voice.noteOnDeviceDictation()
        voice.noteAutomaticDictation()
        #expect(!http.requests.contains { $0.httpMethod == "PUT" })
    }

    @Test func a409LeavesTheOthersAndTryAgainPutsOnlyThatBot() async throws {
        var built: [String: String] = [:]
        for index in 1...12 { built["bot-\(index)"] = edge() }
        let files = built
        let refuse = Mutex(true)
        let http = ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if request.httpMethod == "PUT" {
                if profile == "bot-1", refuse.withLock({ $0 }) {
                    return (409, #"{"detail":"Managed config"}"#)
                }
                return (200, #"{"ok":true}"#)
            }
            return (200, files[profile] ?? "{}")
        }
        let voice = store(http, bots: twelve(), main: "bot-12")
        await voice.refresh()
        await voice.setVoice("en-US-JennyNeural")
        #expect(voice.lastWrite?.summary == "Set for 11 of 12 Bots.")
        #expect(
            voice.lastWrite?.failures.map(\.line) == ["Bot 1 didn't change: its settings are managed on the gateway."])
        #expect(voice.spoken?.voice == "en-US-JennyNeural")
        refuse.withLock { $0 = false }
        let before = http.requests.filter { $0.httpMethod == "PUT" }.count
        await voice.tryAgain()
        let puts = http.requests.filter { $0.httpMethod == "PUT" }
        #expect(puts.count == before + 1)
        #expect(puts.last?.url?.query == "profile=bot-1")
        #expect(voice.lastWrite == nil)
    }

    @Test func offlineMakesNoRequestAndGivesTheReason() async {
        let http = http(files: ["default": "{}"])
        let session = auth(http)
        let voice = AllBotsVoice(auth: { session }, isOnline: { false })
        voice.setBots([bot("default", "Hermes")], main: "default")
        await voice.refresh()
        await voice.setVoice("en-US-JennyNeural")
        #expect(http.requests.isEmpty)
        #expect(voice.unavailableReason == "Offline. Change voices when the gateway is back.")
    }

    @Test func hiddenAndPausedBotsAreWritten() async {
        let files = ["default": edge(), "courier": edge("en-GB-SoniaNeural"), "tutor": edge("en-GB-SoniaNeural")]
        let http = http(files: files)
        let voice = store(
            http,
            bots: [bot("default", "Hermes"), bot("courier", "Courier"), bot("tutor", "Tutor")])
        await voice.refresh()
        await voice.setVoice("en-US-JennyNeural")
        let profiles = http.requests.filter { $0.httpMethod == "PUT" }.compactMap {
            URLComponents(url: $0.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value
        }
        #expect(Set(profiles) == ["default", "courier", "tutor"])
    }

    @Test func aBotMadeHereGetsTheSharedValues() async throws {
        let files = Mutex(["default": edge("en-US-JennyNeural"), "ops": edge("en-US-JennyNeural")])
        let http = ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if request.httpMethod == "PUT" {
                files.withLock { $0[profile] = #"{"tts":{"provider":"edge","edge":{"voice":"en-US-JennyNeural"}}}"# }
                return (200, #"{"ok":true}"#)
            }
            return (200, files.withLock { $0[profile] } ?? "{}")
        }
        let voice = store(http, bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await voice.refresh()
        await voice.applyShared(to: bot("scout", "Scout"))
        let put = try #require(http.requests.last { $0.httpMethod == "PUT" })
        #expect(put.url?.query == "profile=scout")
        let body = try JSONDecoder().decode(JSONValue.self, from: try #require(put.httpBody))
        #expect(body["config"]?["tts"]?["edge"]?["voice"] == "en-US-JennyNeural")
    }

    @Test func aBotThatAppearsInTheRosterGetsNoPut() async {
        let files = Mutex(["default": "{}"])
        let http = ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if request.httpMethod == "PUT" { return (200, #"{"ok":true}"#) }
            return (200, files.withLock { $0[profile] } ?? "{}")
        }
        let voice = store(http, bots: [bot("default", "Hermes")])
        await voice.refresh()
        files.withLock { $0["scout"] = edge("en-GB-SoniaNeural") }
        voice.setBots([bot("default", "Hermes"), bot("scout", "Scout")], main: "default")
        await voice.refresh()
        #expect(!http.requests.contains { $0.httpMethod == "PUT" })
        #expect(voice.voiceDiffers.map(\.name) == ["Scout"])
    }

    @Test func aRefreshDuringAWriteLeavesTheSharedVoice() async throws {
        var built: [String: String] = [:]
        for index in 1...12 { built["bot-\(index)"] = edge() }
        let files = Mutex(built)
        let hold = Mutex(true)
        let http = ScriptedHTTP { request in
            let profile =
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "profile" }?.value ?? ""
            if request.httpMethod == "PUT" {
                files.withLock {
                    $0[profile] = #"{"tts":{"provider":"edge","edge":{"voice":"en-US-JennyNeural"}}}"#
                }
                while hold.withLock({ $0 }) { await Task.yield() }
                return (200, #"{"ok":true}"#)
            }
            return (200, files.withLock { $0[profile] } ?? "{}")
        }
        let voice = store(http, bots: twelve(), main: "bot-12")
        await voice.refresh()
        let write = Task { await voice.setVoice("en-US-JennyNeural") }
        try await waitUntilOnMain { voice.writing != nil }
        await voice.refresh()
        #expect(voice.spoken?.voice == "en-US-AriaNeural")
        #expect(voice.voiceDiffers.isEmpty)
        hold.withLock { $0 = false }
        await write.value
        #expect(voice.spoken?.voice == "en-US-JennyNeural")
        #expect(voice.voiceDiffers.isEmpty)
    }

    @Test func hiddenAndPausedDemoBotsAreWritten() async {
        let model = AppModel.demo()
        await model.voice.refresh()
        await model.voice.setVoice("en-US-JennyNeural")
        #expect(model.voice.demoConfigs["courier"]?.voices["edge"] == "en-US-JennyNeural")
        #expect(model.voice.demoConfigs["tutor"]?.voices["edge"] == "en-US-JennyNeural")
    }

    @Test func automaticDictationIsOfferedOnlyWhileEveryBotIsUnset() async {
        let unset = store(
            http(files: ["default": "{}", "ops": "{}"]),
            bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await unset.refresh()
        #expect(unset.offersAutomaticDictation)
        let mixed = store(
            http(files: ["default": "{}", "ops": #"{"stt":{"provider":"groq"}}"#]),
            bots: [bot("default", "Hermes"), bot("ops", "Ops")])
        await mixed.refresh()
        #expect(!mixed.offersAutomaticDictation)
    }

    @Test func theDemoShowsAtlasAndOpsDiffering() async {
        let model = AppModel.demo()
        await model.voice.refresh()
        #expect(Set(model.voice.voiceDiffers.map(\.name)) == ["Atlas", "Ops"])
        #expect(model.voice.spoken?.voice == "en-US-AriaNeural")
    }

    @Test func aBotMadeInTheDemoGetsTheSharedVoice() async throws {
        let model = AppModel.demo()
        await model.voice.refresh()
        let made = try await model.createBot(BotName("Scout Two"), description: nil, picture: nil)
        try await waitUntilOnMain { model.voice.demoConfigs[made.id] != nil }
        #expect(model.voice.demoConfigs[made.id]?.voices["edge"] == "en-US-AriaNeural")
        #expect(!model.voice.voiceDiffers.contains { $0.profile == made.id })
    }
}
