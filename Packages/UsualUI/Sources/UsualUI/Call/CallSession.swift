import Foundation
import HermesKit
import Observation

/// One call to you, whatever engine it's on: which engine runs (`begin`), switching it (the
/// settings, Use On-device, Use Gateway), what it says to VoiceOver and the trace, a card it waits
/// on, and its clock. The tray (`CallTray`) draws one.
@MainActor
@Observable
final class CallSession {
    private(set) var call: any CallEngine
    /// Whether GPT-Live can run for this agent; `nil` until the gateway answers.
    private(set) var liveStatus: VoiceLiveStatus?
    /// Set when the chosen engine can't run, e.g. GPT-Live without an OpenAI key on the gateway.
    private(set) var engineProblem: String?
    /// The engine was switched from Gateway in the call: if On-device can't start, it offers the
    /// way back.
    private(set) var cameFromGateway = false
    /// The cards already in the chat when this call's words went: only a new one is waiting on
    /// this call. `nil` outside a turn's thinking and for the moment it starts, until
    /// `phaseChanged` takes it: that runs after the state has changed, and a stale or empty set
    /// read the chat's old cards as new (`waiting-on-card` for a few ms at every turn).
    private var cardsBefore: Set<String>?
    private(set) var clock = CallClock()
    /// The gateway's speech services, from the view's environment.
    @ObservationIgnored var services = Services()
    /// Whether the call picks its engine from the settings as it starts; not for one handed in.
    @ObservationIgnored private let picksEngine: Bool
    /// Hung up: nothing starts after this, whatever was still waiting on the gateway. A later
    /// `begin` clears it, so a new call on the same session can start.
    private(set) var isOver = false
    /// Raised by every engine change and by hanging up. Whatever comes back from a wait to find
    /// it raised ends the engine it made and gives up, so only the newest engine is ever on.
    private var generation = 0
    /// The start that's still wanted. Hang-up clears it at one place; every path that would start
    /// or keep an engine goes through `isPending`, so a wait that returns after End cannot leave
    /// a microphone on.
    private var pending: Int?
    /// Where the engine choice, the gateway's answer and the clock come from; tests replace them.
    @ObservationIgnored var hooks = Hooks()

    struct Services {
        var voiceLive: VoiceLiveService?
        var transcriber: GatewayTranscriber?
        var speaker: GatewaySpeaker?
    }

    struct Hooks {
        var choice: () -> String = { CallSettings.engine }
        /// Whether GPT-Live can run; `nil` asks the gateway (`services.voiceLive`).
        var liveStatus: (() async -> VoiceLiveStatus?)?
        /// The engine for a choice; `nil` makes the real one.
        var engine: ((CallSettings.Engine) -> (any CallEngine)?)?
        var now: () -> Date = { .now }
    }

    /// The Hermes profile whose voice and speech the gateway uses.
    @ObservationIgnored private let profile: String

    init(thread: ChatThread, profile: String) {
        picksEngine = true
        self.profile = profile
        call = VoiceCall(thread: thread)
    }

    /// A call on `engine` as it is: for tests and `CallShow`, which mustn't reach a microphone.
    init(engine: any CallEngine) {
        picksEngine = false
        profile = engine.thread.contactID
        call = engine
    }

    /// Picks the engine (`CallSettings.resolve`) and starts the call. `false` when the chosen
    /// engine can't run: the settings should open, to choose another.
    @discardableResult func begin() async -> Bool {
        // A new call after hang-up: clear the latch and put a resting engine back.
        if isOver {
            isOver = false
            if picksEngine { call = VoiceCall(thread: call.thread) }
        }
        let mine = generation
        pending = mine
        defer { if pending == mine { pending = nil } }
        guard picksEngine else {
            await startCall(mine)
            return true
        }
        let choice = hooks.choice()
        if choice != "apple", choice != CallSettings.gateway {
            if let ask = hooks.liveStatus {
                liveStatus = await ask()
            } else if let voiceLive = services.voiceLive {
                liveStatus = try? await voiceLive.status(profile: profile)
            }
        }
        // Hung up or switched while the gateway answered: only a still-pending start may commit.
        guard isPending(mine) else { return true }
        let engine = CallSettings.resolve(choice: choice, status: liveStatus)
        if case .unavailable(let problem) = engine {
            engineProblem = problem
            return false
        }
        if let made = hooks.engine.map({ $0(engine) }) ?? makeEngine(engine) { call = made }
        await startCall(mine)
        return true
    }

    private func makeEngine(_ engine: CallSettings.Engine) -> (any CallEngine)? {
        switch engine {
        case .onDevice, .unavailable: return nil
        case .gptLive:
            return services.voiceLive.map { LiveCall(thread: call.thread, profile: profile, service: $0) }
        case .gateway:
            guard let transcriber = services.transcriber, let speaker = services.speaker else { return nil }
            return GatewayCall(thread: call.thread, profile: profile, transcriber: transcriber, speaker: speaker)
        }
    }

    /// Whether `mine` is still the start hang-up hasn't cancelled.
    private func isPending(_ mine: Int) -> Bool { pending == mine && !isOver }

    /// Starts the engine unless hang-up (or a newer start) cancelled `mine`, and ends it again if
    /// that happened while it started — so a late `start` cannot keep the microphone.
    private func startCall(_ mine: Int) async {
        guard isPending(mine) else { return }
        let engine = call
        await engine.start()
        if !isPending(mine) { engine.end() }
    }

    /// Ends the engine on now for another; what was still on its way to start gives up.
    private func replace(with engine: any CallEngine) {
        generation += 1
        call.end()
        engineProblem = nil
        call = engine
    }

    /// The engine setting changed: end this call and start one with the new engine. The clock
    /// goes on: it's still one call to you.
    @discardableResult func restart() async -> Bool {
        guard !isOver else { return true }
        cameFromGateway = false
        replace(with: VoiceCall(thread: call.thread))
        return await begin()
    }

    /// The gateway failed or can't hear you: go on with this device's speech, leaving the setting
    /// as it is.
    func useOnDevice() async {
        guard !isOver else { return }
        cameFromGateway = call is GatewayCall
        replace(with: VoiceCall(thread: call.thread))
        let mine = generation
        pending = mine
        await startCall(mine)
    }

    /// The recognizer hears no words: go on with the Bot's own speech-to-text, leaving the setting
    /// as it is. Only when you press it: your voice then leaves the device.
    func useGateway() async {
        guard !isOver, let transcriber = services.transcriber, let speaker = services.speaker else { return }
        cameFromGateway = false
        replace(with: GatewayCall(thread: call.thread, profile: profile, transcriber: transcriber, speaker: speaker))
        let mine = generation
        pending = mine
        await startCall(mine)
    }

    /// What the view saw the engine's phase become.
    func phaseChanged(_ phase: VoiceCall.Phase) {
        cardsBefore = phase == .thinking ? cards : nil
        clock.take(phase, at: hooks.now())
    }

    /// Ends the call, once; how long it was up, or `nil` if it never came up or was already over.
    /// Clears the pending start here — the one place every connecting path answers to.
    func hangUp() -> Int? {
        guard !isOver else { return nil }
        isOver = true
        pending = nil
        generation += 1
        call.end()
        let now = hooks.now()
        clock.take(.ended, at: now)
        return clock.seconds(at: now)
    }

    /// Hangs up and, if the call came up, leaves its line in the call's own chat, whichever chat
    /// is on screen now (a chat switch ends the call after the pane has moved on).
    func finish() {
        guard let seconds = hangUp() else { return }
        call.thread.addVoiceCall(seconds: seconds)
    }

    var hearing: (any CallHearing)? { call as? any CallHearing }

    /// What's wrong with the call, in its own words: the engine can't run, or it failed.
    var problem: String? {
        if let engineProblem { return engineProblem }
        if case .failed(let message) = call.phase { return message }
        return nil
    }

    /// For VoiceOver: what the call is doing. Not drawn: the dots and buttons say it on screen.
    func status(agentName: String) -> String {
        switch call.phase {
        case .starting: return String(localized: "Connecting")
        case .ended: return String(localized: "Call ended")
        case .failed(let message): return message
        // Muted says so whatever else is going on: nothing you say is heard.
        case _ where call.muted: return String(localized: "Muted")
        case .listening:
            switch hearing?.ear {
            case .hearing: return String(localized: "Hearing you")
            case .missed: return String(localized: "Didn't catch that")
            case .waiting, nil: return String(localized: "Listening")
            }
        case .thinking:
            return waitsOnCard ? String(localized: "Needs your OK in the chat") : String(localized: "Thinking")
        case .speaking: return String(localized: "\(agentName) is speaking")
        }
    }

    /// The same, for the trace: never words.
    var state: String {
        CallStatus.state(phase: call.phase, muted: call.muted, ear: hearing?.ear, waitsOnCard: waitsOnCard)
    }

    private var cards: Set<String> {
        Set(call.thread.approvals.map { "a\($0.id)" } + call.thread.secrets.map { "s\($0.id)" })
    }

    var waitsOnCard: Bool { CallStatus.waitsOnCard(cards: cards, before: cardsBefore) }
}

/// A call's time, from when it first came up: through an engine switch or a restart, which are
/// still one call to you, and not the engines' own `started`, which is when each was made. It
/// stops while the call has failed.
struct CallClock: Equatable {
    private(set) var connectedAt: Date?
    private(set) var stoppedAt: Date?

    /// The call came up: a call that failed or ended while connecting has no time.
    var cameUp: Bool { connectedAt != nil }

    mutating func take(_ phase: VoiceCall.Phase, at now: Date) {
        switch phase {
        case .starting: break
        case .failed, .ended:
            if connectedAt != nil, stoppedAt == nil { stoppedAt = now }
        case .listening, .thinking, .speaking:
            if connectedAt == nil {
                connectedAt = now
            } else if let stoppedAt {
                // Back up after a failure (Use On-device): the time it was down doesn't count.
                connectedAt = connectedAt.map { $0 + now.timeIntervalSince(stoppedAt) }
            }
            stoppedAt = nil
        }
    }

    /// Whole seconds up, at `now`; `nil` before the call came up.
    func seconds(at now: Date) -> Int? {
        guard let connectedAt else { return nil }
        return max(0, Int((stoppedAt ?? now).timeIntervalSince(connectedAt)))
    }

    /// `1:12`, and `1:02:03` past an hour.
    static func text(_ seconds: Int) -> String {
        let hours = seconds / 3600
        let minutes = seconds / 60 % 60
        let rest = seconds % 60
        return hours > 0
            ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
    }

    /// "1 minute, 12 seconds", for VoiceOver.
    static func spoken(_ seconds: Int) -> String {
        Duration.seconds(seconds).formatted(.units(allowed: [.hours, .minutes, .seconds], width: .wide))
    }
}

/// What a call is doing, in words for its trace and VoiceOver (`CallSession.state`).
enum CallStatus {
    static func state(phase: VoiceCall.Phase, muted: Bool, ear: CallEar?, waitsOnCard: Bool) -> String {
        switch phase {
        case .starting: return "connecting"
        case .ended: return "ended"
        case .failed: return "failed"
        case _ where muted: return "muted"
        case .listening:
            switch ear {
            case .hearing: return "hearing"
            case .missed: return "missed"
            case .waiting, nil: return "listening"
            }
        case .thinking: return waitsOnCard ? "waiting-on-card" : "thinking"
        case .speaking: return "speaking"
        }
    }

    /// A card came up after this call's words went: the turn waits on it. Before the snapshot is
    /// taken (`before` is `nil`) nothing is new.
    static func waitsOnCard(cards: Set<String>, before: Set<String>?) -> Bool {
        guard let before else { return false }
        return !cards.subtracting(before).isEmpty
    }
}
