#if DEBUG
    import SwiftUI

    /// `USUALBOT_SHOW_DICTATION=1` with the demo: the open chat's box starts out listening, and the
    /// mic dictates, through `DemoEars` on gateway dictation's own path. No microphone, so no
    /// permission prompt, and the Simulator, which has no speech model, can show it.
    /// `USUALBOT_SHOW_DICTATION=empty` hears no live words, as a gateway that can't stream.
    enum DictationDemo {
        /// The demo's fake, while the switch is on.
        @MainActor static var fake: DictationFake? {
            guard let mode else { return nil }
            return DictationFake(ears: { DemoEars(streams: mode == "1") }, opensListening: !opened)
        }

        private static var mode: String? {
            let mode = ProcessInfo.processInfo.environment["USUALBOT_SHOW_DICTATION"]
            let demo =
                ProcessInfo.processInfo.environment["USUALBOT_DEMO"] == "1"
                || ProcessInfo.processInfo.arguments.contains("--demo")
            return demo && (mode == "1" || mode == "empty") ? mode : nil
        }

        /// The first box to appear starts listening; the rest wait for the mic.
        @MainActor static var opened = false
    }

    /// Dictation through fake ears, as gateway dictation, in place of the microphone: for tests
    /// (`\.dictationFake`) and the demo (`DictationDemo`).
    struct DictationFake {
        let ears: @MainActor () -> any GatewayEars
        /// The box starts listening as it appears.
        var opensListening = true
    }

    extension EnvironmentValues {
        @Entry var dictationFake: DictationFake?
    }

    /// Made-up levels while it listens; with `streams`, live words as a streaming gateway gives
    /// them; and the words about half a second after Stop.
    @MainActor
    final class DemoEars: GatewayEars {
        private let streams: Bool
        private var running: Task<Void, Never>?
        private var said = ""

        static let words = ["Can you", "Can you check whether", "Can you check whether last night's backup finished"]

        init(streams: Bool) { self.streams = streams }

        let file = URL(filePath: "/dev/null")

        func permissionProblem() async -> String? { nil }

        func begin(onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void) {
            let streams = streams
            running = Task { [weak self] in
                var tick = 0
                while !Task.isCancelled {
                    // Speech-like: syllables over a quiet room, with a breath now and then.
                    let phase = Double(tick)
                    let level = tick % 23 < 4 ? 0.05 : 0.18 + 0.3 * abs(sin(phase * 0.9)) * abs(sin(phase * 0.23))
                    onLevel(level)
                    if streams, tick % 14 == 13, let self, let next = Self.words.dropFirst(tick / 14).first {
                        said = next
                        onWords(next)
                    }
                    tick += 1
                    try? await Task.sleep(for: .milliseconds(70))
                }
            }
        }

        func end() {
            running?.cancel()
            running = nil
        }

        func transcript() async throws -> String {
            try await Task.sleep(for: .milliseconds(500))
            return streams ? (said.isEmpty ? "" : said + "?") : Self.words.last! + "?"
        }

        func release() {}
        func close() { end() }
    }
#endif
