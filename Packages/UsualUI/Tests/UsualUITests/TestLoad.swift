#if os(macOS)
    import Foundation
    import Testing

    /// A busy CI runner's main thread, made on purpose so a test that leans on the machine's
    /// speed fails here too. Started by the first hosted window a test makes.
    ///
    /// `USUALUI_TEST_MAIN_LOAD=<held>/<period>` (milliseconds; `/50` when left out) holds the
    /// main thread for `held` out of every `period`, as other suites' layouts keep it. It's held
    /// asleep, so it costs no CPU: the developer's gateway shares the Mac. Holds of 200–500 ms are
    /// what a starved runner looks like. A value that doesn't read as that leaves it off.
    @MainActor enum TestLoad {
        private static var started = false

        /// The hold and period a value asks for, in milliseconds, or `nil` for one that isn't
        /// `<held>` or `<held>/<period>` with 0 < held < period ≤ 60 s.
        nonisolated static func parse(_ value: String) -> (held: Int, period: Int)? {
            let parts = value.split(separator: "/", omittingEmptySubsequences: false)
            guard (1...2).contains(parts.count), let held = Int(parts[0]) else { return nil }
            let period = parts.count == 2 ? Int(parts[1]) : 50
            guard let period, held > 0, held < period, period <= 60_000 else { return nil }
            return (held, period)
        }

        /// Holds the calling thread, as another suite's work holds the main one, without a core.
        private static func hold(_ seconds: Double) {
            // sleep-ok: the hold is the load
            Thread.sleep(forTimeInterval: seconds)
        }

        static func startIfAsked() {
            guard !started else { return }
            started = true
            guard let value = ProcessInfo.processInfo.environment["USUALUI_TEST_MAIN_LOAD"],
                let (held, period) = parse(value)
            else { return }
            Task { @MainActor in
                while true {
                    hold(Double(held) / 1000)
                    // sleep-ok: the gap the load leaves the tests in each period
                    try? await Task.sleep(for: .milliseconds(period - held))
                }
            }
        }
    }

    struct TestLoadTests {
        @Test func onlyAWellFormedLoadStartsIt() {
            #expect(TestLoad.parse("300/400")! == (300, 400))
            #expect(TestLoad.parse("30")! == (30, 50))
            for bad in [
                "abc/50", "300/abc", "50/50", "0/50", "-5/50", "1/2/3", "", "/50", "300/", "9223372036854775807",
                "1/9223372036854775807",
            ] {
                #expect(TestLoad.parse(bad) == nil, "\(bad)")
            }
        }
    }
#endif
