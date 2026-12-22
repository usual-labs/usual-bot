#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import QuartzCore
    import UsualUI

    /// `USUALBOT_ZOOM_BENCH=<file>`: opens up to seven other chats and comes back, as the panel bench
    /// does, scrolls the chat up so more of it is loaded, then zooms in and out ten times, as ⌘+
    /// and ⌘− do, and three times more in quick taps (`USUALBOT_ZOOM_BENCH_TAP=<ms>` apart, 100 by
    /// default). For each it writes the time to the first frame drawn after it, the main thread's
    /// CPU time to then, what ran before that frame and in the four seconds after (`PerfCounts`), and
    /// the longest gap between frames in the four seconds after; then the median and worst. It puts the
    /// zoom back as it was and quits. Run it with `--demo-long-chat`.
    ///
    /// It writes the zoom and the open chat to the app's settings, as the menu and the sidebar do,
    /// and every other copy of the app on this Mac follows them (`CFFIXED_USER_HOME` doesn't keep
    /// them apart): run it only with no other copy open. Its window stays where the system put it,
    /// never floated (`USUALBOT_BENCH_FRONT` is ignored here). Zoom's own costs are measured in
    /// the test process instead (`StagedZoomBench`).
    @MainActor final class ZoomBench: NSObject {
        private static var running: ZoomBench?

        static func startIfAsked(model: AppModel) {
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH"], !path.isEmpty else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                let defaults = UserDefaults.standard
                let agents = model.contacts.filter { $0.kind == .agent }.map(\.id)
                let stored = defaults.string(forKey: AppModel.selectedContactKey)
                guard let shown = agents.first(where: { $0 == stored }) ?? agents.first else {
                    try? "no chat to open\n".write(toFile: path, atomically: true, encoding: .utf8)
                    return
                }
                // `USUALBOT_ZOOM_BENCH_KEPT=<count>`: other chats opened first, 7 by default.
                let kept = ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_KEPT"].flatMap(Int.init) ?? 7
                let others = agents.filter { $0 != shown }.prefix(kept)
                for (index, id) in (others + [shown]).enumerated() {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(index)) {
                        defaults.set(id, forKey: AppModel.selectedContactKey)
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(others.count + 1)) {
                    running = ZoomBench(path: path)
                    running?.start()
                }
            }
        }

        private static let key = "zoom"
        /// How long after a step's first frame its catch-up is watched.
        private static let after: CFTimeInterval = 4
        private static let steps = 10
        private static let tap =
            ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_TAP"].flatMap(Double.init) ?? 100
        /// `USUALBOT_ZOOM_BENCH_TURNS=<count>`: turns of the wheel up the chat before zooming.
        private static let turns =
            ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_TURNS"].flatMap(Int.init) ?? 24
        private let path: String
        private var link: CADisplayLink?
        private var lines: [String] = []
        private var lastFrame: CFTimeInterval = 0
        /// The step being timed: when, the counts and CPU then, and what's been seen since.
        private var stepAt: CFTimeInterval?
        private var countsAt = PerfCounts.now
        private var cpuAt: Double = 0
        private var first: (ms: Double, cpu: Double, counts: PerfCounts.Snapshot)?
        private var longestAfter: CFTimeInterval = 0
        private var levelsQuick = false
        private var done: CheckedContinuation<Void, Never>?
        private var results: [(first: Double, cpu: Double, after: Double, quick: Bool)] = []

        private init(path: String) { self.path = path }

        private func start() {
            guard let window = NSApp.windows.first(where: \.isVisible), let view = window.contentView else {
                try? "no window\n".write(toFile: path, atomically: true, encoding: .utf8)
                return
            }
            let original = UserDefaults.standard.object(forKey: Self.key)
            link = view.displayLink(target: self, selector: #selector(frame(_:)))
            link?.add(to: .main, forMode: .common)
            Task { @MainActor in
                await scrollUp(in: window)
                try? await Task.sleep(for: .seconds(2))
                UserDefaults.standard.set(2, forKey: Self.key)
                try? await Task.sleep(for: .seconds(2))
                for step in 0..<Self.steps {
                    await measure(step % 2 == 0 ? 3 : 2, quick: false)
                }
                // Quick taps: three steps, the frame timed from the first to the one after the last.
                for _ in 0..<3 {
                    await measure([3, 4, 5], quick: true)
                    await measure([4, 3, 2], quick: true)
                }
                if let original {
                    UserDefaults.standard.set(original, forKey: Self.key)
                } else {
                    UserDefaults.standard.removeObject(forKey: Self.key)
                }
                try? (([BenchWindow.note(window)] + lines + summary).joined(separator: "\n") + "\n").write(
                    toFile: path, atomically: true, encoding: .utf8)
                exit(0)
            }
        }

        private func measure(_ level: Int, quick: Bool) async {
            await measure([level], quick: quick)
        }

        private func measure(_ levels: [Int], quick: Bool) async {
            levelsQuick = quick
            first = nil
            longestAfter = 0
            countsAt = PerfCounts.now
            cpuAt = Self.mainThreadCPU()
            let now = CACurrentMediaTime()
            stepAt = now
            lastFrame = now
            UserDefaults.standard.set(levels[0], forKey: Self.key)
            for (index, level) in levels.enumerated().dropFirst() {
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.tap / 1000 * Double(index)) {
                    UserDefaults.standard.set(level, forKey: Self.key)
                }
            }
            await withCheckedContinuation { done = $0 }
        }

        @objc private func frame(_ link: CADisplayLink) {
            let now = CACurrentMediaTime()
            defer { lastFrame = now }
            guard let stepAt else { return }
            if let first {
                longestAfter = max(longestAfter, now - lastFrame)
                guard now - stepAt >= first.ms / 1000 + Self.after else { return }
                let after = PerfCounts.now - countsAt - first.counts
                let quick = levelsQuick
                results.append((first.ms, first.cpu, longestAfter * 1000, quick))
                lines.append(
                    String(
                        format:
                            "%@ to %@: first frame %.0f ms, main thread %.0f ms; before it %@; after it %@, longest gap %.0f ms",
                        quick ? "quick taps" : "step", "\(UserDefaults.standard.integer(forKey: Self.key))",
                        first.ms, first.cpu, Self.describe(first.counts), Self.describe(after), longestAfter * 1000))
                self.stepAt = nil
                done?.resume()
                done = nil
            } else {
                // A quick run's frame counts once the last tap is in.
                let lastTap = (levelsQuick ? Self.tap / 1000 * 2 : 0)
                guard now - stepAt >= lastTap else { return }
                first = ((now - stepAt) * 1000, (Self.mainThreadCPU() - cpuAt) * 1000, PerfCounts.now - countsAt)
            }
        }

        private static func describe(_ counts: PerfCounts.Snapshot) -> String {
            "rows \(counts.rowBodies) (hidden \(counts.hiddenRowBodies)), texts \(counts.texts) "
                + "(hidden \(counts.hiddenTexts)), measures \(counts.measures) (hidden \(counts.hiddenMeasures))"
        }

        private var summary: [String] {
            [false, true].map { quick in
                let runs = results.filter { $0.quick == quick }
                func spread(_ values: [Double]) -> String {
                    let sorted = values.sorted()
                    guard let worst = sorted.last else { return "-" }
                    return String(format: "%.0f/%.0f", sorted[sorted.count / 2], worst)
                }
                return
                    "\(quick ? "quick taps" : "steps") (median/worst, ms): first frame \(spread(runs.map(\.first))), "
                    + "main thread \(spread(runs.map(\.cpu))), longest gap after \(spread(runs.map(\.after)))"
            }
        }

        /// Turns of a wheel over the conversation, as `ScrollBench` sends them, so earlier pages load.
        private func scrollUp(in window: NSWindow) async {
            guard let scrollView = Self.transcript(in: window) else { return }
            for _ in 0..<Self.turns {
                for _ in 0..<96 {
                    Self.send(10, to: scrollView)
                    try? await Task.sleep(for: .milliseconds(8))
                }
                try? await Task.sleep(for: .milliseconds(400))
            }
        }

        private static func transcript(in window: NSWindow) -> NSScrollView? {
            var found: [NSScrollView] = []
            func walk(_ view: NSView) {
                if let scroll = view as? NSScrollView, !scroll.isHiddenOrHasHiddenAncestor { found.append(scroll) }
                view.subviews.forEach(walk)
            }
            window.contentView.map(walk)
            return found.max { $0.frame.width < $1.frame.width }
        }

        private static func send(_ dy: Int32, to scrollView: NSScrollView) {
            guard
                let cg = CGEvent(
                    scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: dy, wheel2: 0, wheel3: 0)
            else { return }
            let point = scrollView.convert(NSPoint(x: scrollView.bounds.midX, y: scrollView.bounds.midY), to: nil)
            if let window = scrollView.window {
                cg.location = CGPoint(
                    x: window.frame.minX + point.x,
                    y: (NSScreen.screens.first?.frame.height ?? 0) - window.frame.minY - point.y)
                cg.setIntegerValueField(.mouseEventWindowUnderMousePointer, value: Int64(window.windowNumber))
            }
            cg.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
            cg.setIntegerValueField(.scrollWheelEventPointDeltaAxis1, value: Int64(dy))
            cg.timestamp = clock_gettime_nsec_np(CLOCK_UPTIME_RAW)
            guard let event = NSEvent(cgEvent: cg) else { return }
            scrollView.scrollWheel(with: event)
        }

        private static func mainThreadCPU() -> Double {
            var time = timespec()
            clock_gettime(CLOCK_THREAD_CPUTIME_ID, &time)
            return Double(time.tv_sec) + Double(time.tv_nsec) / 1e9
        }
    }
#endif
