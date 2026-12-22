#if os(macOS)
    import Foundation

    /// Load a busy CI runner puts on a test, made on purpose so a test that leans on the
    /// machine's speed fails here too. Started by the first hosted window a test makes.
    /// - `USUALUI_TEST_MAIN_LOAD=<held>/<period>` (milliseconds; `/50` when left out): the main
    ///   thread held for `held` out of every `period`, as other suites' layouts keep it. It's held
    ///   asleep, so it costs no CPU: the developer's gateway shares the Mac. Holds of 200–500 ms
    ///   are what reproduce a starved runner.
    /// - `USUALUI_TEST_CPU_LOAD=<threads>`, at most 4: that many threads spinning, so work off
    ///   the main thread (text detection, WebKit's) waits for a core. Only when holding the main
    ///   thread isn't enough to show a failure.
    @MainActor enum TestLoad {
        private static var started = false

        /// Holds the calling thread, as another suite's work holds the main one, without a core.
        private static func hold(_ seconds: Double) {
            // sleep-ok: the hold is the load
            Thread.sleep(forTimeInterval: seconds)
        }

        static func startIfAsked() {
            guard !started else { return }
            started = true
            let environment = ProcessInfo.processInfo.environment
            if let threads = environment["USUALUI_TEST_CPU_LOAD"].flatMap({ Int($0) }), threads > 0 {
                for _ in 0..<min(threads, 4) {
                    let thread = Thread {
                        var spin = 0
                        while true { spin &+= 1 }
                    }
                    thread.qualityOfService = .userInitiated
                    thread.start()
                }
            }
            guard let value = environment["USUALUI_TEST_MAIN_LOAD"] else { return }
            let parts = value.split(separator: "/").compactMap { Int($0) }
            guard let held = parts.first, held > 0 else { return }
            let period = max(parts.dropFirst().first ?? 50, held + 1)
            Task { @MainActor in
                while true {
                    hold(Double(held) / 1000)
                    // sleep-ok: the gap the load leaves the tests in each period
                    try? await Task.sleep(for: .milliseconds(period - held))
                }
            }
        }
    }
#endif
