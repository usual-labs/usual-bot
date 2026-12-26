#if DEBUG
    import HermesKit
    import SwiftUI

    /// `USUALBOT_SHOW_DICTATION=1` with the demo: the open chat's box starts out listening, and the
    /// mic dictates, through `DemoEars` on gateway dictation's own path. No microphone, so no
    /// permission prompt, and the Simulator, which has no speech model, can show it.
    /// Other values show one state each from launch, on the same path:
    /// - `empty`: no live words, as a gateway that can't stream.
    /// - `starting`: stays starting (the microphone's answer never comes) until Stop or ✕.
    /// - `denied`: the microphone is refused.
    /// - `fail`: the gateway can't transcribe the recording; asked again, it can.
    /// - `slow`: live words, and the transcript takes 4 s after Stop or Send.
    enum DictationDemo {
        enum Mode: String {
            case live = "1", empty, starting, denied, fail, slow
        }

        /// The demo's fake, while the switch is on.
        @MainActor static var fake: DictationFake? {
            guard let mode else { return nil }
            return DictationFake(ears: { DemoEars(mode: mode) }, opensListening: !opened)
        }

        private static var mode: Mode? {
            let demo =
                ProcessInfo.processInfo.environment["USUALBOT_DEMO"] == "1"
                || ProcessInfo.processInfo.arguments.contains("--demo")
            guard demo, let value = ProcessInfo.processInfo.environment["USUALBOT_SHOW_DICTATION"] else { return nil }
            return Mode(rawValue: value)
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
        /// The Mac's tests: the iPhone's bar (`MessageBox.dictationBar`) in place of the Mac's box.
        var bar: Bool?
    }

    extension EnvironmentValues {
        @Entry var dictationFake: DictationFake?
        /// Tests: where the box's controls are, by name, `nil` once gone (`TestFrame`).
        @Entry var testFrames: (@MainActor (String, CGRect?) -> Void)?
    }

    /// Made-up levels, live words where the mode streams, and the words 0.5 s after Stop (`slow`: 4 s).
    @MainActor
    final class DemoEars: GatewayEars {
        fileprivate let mode: DictationDemo.Mode
        private var streams: Bool { mode == .live || mode == .slow }
        private var running: Task<Void, Never>?
        private var said = ""
        private var failures = 0

        /// Enough to pass three lines of the iPhone's box, so they scroll.
        static let words = [
            "Can you", "Can you check whether", "Can you check whether last night's backup finished",
            "Can you check whether last night's backup finished, and if it didn't,",
            "Can you check whether last night's backup finished, and if it didn't, start it again",
            "Can you check whether last night's backup finished, and if it didn't, start it again from the last good snapshot",
            "Can you check whether last night's backup finished, and if it didn't, start it again from the last good snapshot and tell me when it's done",
        ]

        init(mode: DictationDemo.Mode) { self.mode = mode }

        func permissionProblem() async -> String? {
            switch mode {
            case .denied: return String(localized: "Turn on the microphone for Usual Bot in Settings › Privacy.")
            case .starting:
                // The answer never comes: Stop and ✕ end the start without it.
                try? await Task.sleep(for: .seconds(3600))
                return nil
            default: return nil
            }
        }

        /// `empty` is a gateway that can't stream: it says so before any words.
        func begin(
            onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
            cantStream: @escaping @MainActor () -> Void
        ) {
            // Before `begin` returns, so the first listening frame already has the hint: a Task
            // left the taller box's top strip empty until it ran.
            if case .empty = mode { cantStream() }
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
            try await Task.sleep(for: .milliseconds(mode == .slow ? 4000 : 500))
            if mode == .fail, failures == 0 {
                failures += 1
                throw GatewayError.http(status: 500, message: "the provider timed out")
            }
            return streams ? (said.isEmpty ? "" : said + "?") : Self.words[2] + "?"
        }

        func release() {}
        func close() { end() }
    }

    /// Reports a control's frame in the window to a test that asks (`testFrames`).
    struct TestFrame: ViewModifier {
        let name: String
        @Environment(\.testFrames) private var report

        func body(content: Content) -> some View {
            content
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    report?(name, $0)
                }
                .onDisappear { report?(name, nil) }
        }
    }
#endif
