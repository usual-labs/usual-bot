#if os(macOS)
    import Foundation

    /// Load a busy CI runner puts on a test, made on purpose so a test that leans on the
    /// machine's speed fails here too. Started by the first hosted window a test makes.
    /// - `USUALUI_TEST_MAIN_LOAD=<busy>/<period>` (milliseconds; `/50` when left out): the main
    ///   thread busy for `busy` out of every `period`, as other suites' layouts keep it.
    /// - `USUALUI_TEST_CPU_LOAD=<threads>`: that many threads spinning, so work off the main
    ///   thread (text detection, WebKit's) waits for a core, as on a runner with three.
    @MainActor enum TestLoad {
        private static var started = false

        static func startIfAsked() {
            guard !started else { return }
            started = true
            let environment = ProcessInfo.processInfo.environment
            if let threads = environment["USUALUI_TEST_CPU_LOAD"].flatMap({ Int($0) }), threads > 0 {
                for _ in 0..<threads {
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
            guard let busy = parts.first, busy > 0 else { return }
            let period = max(parts.dropFirst().first ?? 50, busy + 1)
            Task { @MainActor in
                while true {
                    let end = Date().addingTimeInterval(Double(busy) / 1000)
                    while Date() < end {}
                    // sleep-ok: the gap the load leaves the tests in each period
                    try? await Task.sleep(for: .milliseconds(period - busy))
                }
            }
        }
    }
#endif
