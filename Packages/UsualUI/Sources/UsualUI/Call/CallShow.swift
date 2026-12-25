#if DEBUG
    import Foundation
    import HermesKit
    import Observation

    /// A call held in one state, for screenshots (Debug builds only): with
    /// `USUALBOT_SHOW_CALL=<connecting|listening|speaking|muted|notice|failed|card>` the first chat
    /// that's ready starts a call on this engine, through the same view and host as a real one. It
    /// reaches no microphone, asks for no permission and sends nothing: connecting lasts a blink
    /// in the demo, and a failure or a card can't be fed (`CallFeed`).
    @MainActor
    @Observable
    final class CallShow: CallEngine, CallHearing {
        enum State: String, CaseIterable {
            case connecting, listening, speaking, muted, notice, failed, card
        }

        let thread: ChatThread
        let shown: State
        private(set) var phase = VoiceCall.Phase.starting
        let transcript: [VoiceCall.Line] = []
        let heard = ""
        private(set) var levels = [Double](repeating: 0, count: 14)
        var muted = false
        private(set) var notice: CallWatch.Notice?
        let ear = CallEar.waiting

        static var state: State? {
            ProcessInfo.processInfo.environment["USUALBOT_SHOW_CALL"].flatMap(State.init(rawValue:))
        }

        /// Which engine's settings rows this held call stands in for. `-callEngine` is the same
        /// launch argument `CallFeed` reads; `USUALBOT_SHOW_CALL_ENGINE` is the environment form.
        /// Neither writes the stored engine. Default is on-device, as the rows were before.
        static var standIn: CallSettings.Engine {
            let environment = ProcessInfo.processInfo.environment["USUALBOT_SHOW_CALL_ENGINE"]
            let argument =
                UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)["callEngine"] as? String
            switch environment ?? argument {
            case "gateway": return .gateway
            case "gpt-live": return .gptLive
            default: return .onDevice
            }
        }

        /// Made-up GPT-Live voice and model for the held call's read-only row.
        static let liveStatus = VoiceLiveStatus(
            mode: "gpt-live", available: true, model: "gpt-realtime", voice: "Marin")

        private static var started = false

        /// The held call, once a launch, for the first chat that can call.
        static func engine(thread: ChatThread) -> CallShow? {
            guard let state, !started else { return nil }
            started = true
            return CallShow(thread: thread, shown: state)
        }

        init(thread: ChatThread, shown: State) {
            self.thread = thread
            self.shown = shown
        }

        func start() async {
            switch shown {
            case .connecting: break
            case .listening: phase = .listening
            case .speaking: phase = .speaking
            case .muted:
                phase = .listening
                muted = true
            case .notice:
                phase = .listening
                notice = .notHeard
            case .failed:
                phase = .failed(
                    String(localized: "The microphone stopped. End any other call using it, then call again."))
            // A card's wait shows only in VoiceOver's word; on screen it's Thinking.
            case .card: phase = .thinking
            }
        }

        func end() { phase = .ended }
    }
#endif
