#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import QuartzCore
    import UsualUI

    /// `USUALBOT_PANEL_BENCH=<file>`: opens up to seven other chats and comes back, so the Mac keeps
    /// as many built as it would after a while of use, then opens and closes the profile panel
    /// twenty times, as a click on the Bot's name does. For each it writes how long the first and
    /// second frames took from the toggle, the longest gap between frames in the slide (after the
    /// first frame) and in the rest of the second, and the
    /// main thread's CPU time in the second after, when the slide's time started (`SlideTrace`: the
    /// toggle's own update done) and the first frame that has moved; then the median and worst of each for opens and
    /// closes. Then the app quits. The first frame shows where the slide starts, so the second is
    /// the first that has moved; with no slide on the chat, the first has moved already.
    /// `USUALBOT_PANEL_BENCH_WIDTH=<points>` sets the window's width first: a window too narrow for
    /// the sidebar, chat and panel also folds the sidebar to the rail.
    ///
    /// Behind other windows macOS draws at about 30 fps, so the frame times there are coarse; the
    /// CPU time isn't affected.
    @MainActor final class PanelBench: NSObject {
        private static var running: PanelBench?

        static func startIfAsked(model: AppModel) {
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_PANEL_BENCH"], !path.isEmpty else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                let defaults = UserDefaults.standard
                let agents = model.contacts.filter { $0.kind == .agent }.map(\.id)
                // With no chat open the name isn't there to click, and every toggle measures nothing.
                let stored = defaults.string(forKey: AppModel.selectedContactKey)
                guard let shown = agents.first(where: { $0 == stored }) ?? agents.first else {
                    try? "no chat to open\n".write(toFile: path, atomically: true, encoding: .utf8)
                    return
                }
                // The chat on screen and seven before it are what the Mac keeps (`RecentChats`).
                let others = agents.filter { $0 != shown }.prefix(7)
                // Each chat gets time to open; then back to the one you started in.
                for (index, id) in (others + [shown]).enumerated() {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(index)) {
                        defaults.set(id, forKey: AppModel.selectedContactKey)
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(others.count + 1)) {
                    running = PanelBench(path: path)
                    running?.start()
                }
            }
        }

        /// `USUALBOT_PANEL_BENCH_TOGGLES=<count>`, for stills: one open and one close is 2.
        private static let toggles =
            ProcessInfo.processInfo.environment["USUALBOT_PANEL_BENCH_TOGGLES"].flatMap(Int.init) ?? 20
        /// `USUALBOT_PANEL_SLOW`, which slows the slide for stills (`SidePanelMotion`).
        private static let slower = ProcessInfo.processInfo.environment["USUALBOT_PANEL_SLOW"].flatMap(Double.init) ?? 1
        /// The slide is 0.4 s; this leaves time for what it sets off.
        private static let settle: CFTimeInterval = 1 * slower
        /// What the profile's state is stored in (`ContactsSplitView`); a click on the name sets it.
        private static let profileKey = "showsProfile"
        private let path: String
        private var link: CADisplayLink?
        private var toggledAt: CFTimeInterval?
        private var cpuAtToggle: Double = 0
        private var lastFrame: CFTimeInterval = 0
        private var firstFrame: CFTimeInterval?
        private var secondFrame: CFTimeInterval?
        private var results:
            [(
                opening: Bool, first: Double, second: Double, longest: Double, after: Double, cpu: Double,
                start: Double, moved: Double
            )] = []
        /// When the slide's time started (the turn's frame done), from `SlideTrace`.
        private var startedAt: CFTimeInterval?
        /// When an offset was first worked out past the start, and the first frame at or after it:
        /// the first frame that has moved.
        private var movedAt: CFTimeInterval?
        private var movedFrame: CFTimeInterval?
        /// The slide's 0.4 s and a frame.
        private static let slide: CFTimeInterval = 0.45 * slower
        /// The longest gap between frames during the slide, after its first frame.
        private var longest: CFTimeInterval = 0
        /// The longest after the slide, in the rest of the second.
        private var longestAfter: CFTimeInterval = 0
        private var lines: [String] = []
        private var step = 0

        private init(path: String) { self.path = path }

        private func start() {
            guard let window = NSApp.windows.first(where: \.isVisible), let view = window.contentView else {
                try? "no window\n".write(toFile: path, atomically: true, encoding: .utf8)
                return
            }
            if let width = ProcessInfo.processInfo.environment["USUALBOT_PANEL_BENCH_WIDTH"].flatMap(Double.init) {
                var frame = window.frame
                frame.size.width = width
                window.setFrame(frame, display: true)
            }
            UserDefaults.standard.set(false, forKey: Self.profileKey)
            if let window = view.window { BenchWindow.prepare(window) }
            SlideTrace.mark = { [weak self] event, time in
                guard let self, self.toggledAt != nil else { return }
                switch event {
                case "start": if self.startedAt == nil { self.startedAt = time }
                case "moved": if self.movedAt == nil { self.movedAt = time }
                default: break
                }
            }
            link = view.displayLink(target: self, selector: #selector(frame(_:)))
            link?.add(to: .main, forMode: .common)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.next() }
        }

        private func next() {
            guard step < Self.toggles else {
                try?
                    (([BenchWindow.note(NSApp.windows.first(where: \.isVisible))] + lines + summary).joined(
                        separator: "\n") + "\n").write(toFile: path, atomically: true, encoding: .utf8)
                exit(0)
            }
            let opening = step % 2 == 0
            step += 1
            firstFrame = nil
            secondFrame = nil
            startedAt = nil
            movedAt = nil
            movedFrame = nil
            longest = 0
            longestAfter = 0
            let now = CACurrentMediaTime()
            toggledAt = now
            lastFrame = now
            cpuAtToggle = Self.mainThreadCPU()
            UserDefaults.standard.set(opening, forKey: Self.profileKey)
            lines.append(opening ? "open" : "close")
        }

        @objc private func frame(_ link: CADisplayLink) {
            let now = CACurrentMediaTime()
            defer { lastFrame = now }
            guard let toggledAt else { return }
            if movedFrame == nil, let movedAt, now >= movedAt { movedFrame = now - toggledAt }
            if firstFrame == nil {
                firstFrame = now - toggledAt
            } else {
                if secondFrame == nil { secondFrame = now - toggledAt }
                if lastFrame - toggledAt < Self.slide {
                    longest = max(longest, now - lastFrame)
                } else {
                    longestAfter = max(longestAfter, now - lastFrame)
                }
            }
            guard now - toggledAt >= Self.settle, let firstFrame, let secondFrame else { return }
            let cpu = Self.mainThreadCPU() - cpuAtToggle
            let start = ((startedAt ?? toggledAt) - toggledAt) * 1000
            let moved = (movedFrame ?? 0) * 1000
            results.append(
                (
                    step % 2 == 1, firstFrame * 1000, secondFrame * 1000, longest * 1000, longestAfter * 1000,
                    cpu * 1000, start, moved
                ))
            lines[lines.count - 1] += String(
                format:
                    " first frame %.0f ms, second frame %.0f ms, longest gap %.0f ms in the slide, %.0f ms after, "
                    + "main thread %.0f ms, slide's time started %.0f ms, first moved frame %.0f ms",
                firstFrame * 1000, secondFrame * 1000, longest * 1000, longestAfter * 1000, cpu * 1000, start, moved)
            self.toggledAt = nil
            next()
        }

        /// The median and worst of each measure, for opens and for closes.
        private var summary: [String] {
            [true, false].map { opening in
                let runs = results.filter { $0.opening == opening }
                func spread(_ values: [Double]) -> String {
                    let sorted = values.sorted()
                    guard let worst = sorted.last else { return "-" }
                    return String(format: "%.0f/%.0f", sorted[sorted.count / 2], worst)
                }
                return
                    "\(opening ? "opens" : "closes") (median/worst, ms): first frame \(spread(runs.map(\.first))), "
                    + "second frame \(spread(runs.map(\.second))), longest gap in the slide \(spread(runs.map(\.longest))), "
                    + "after \(spread(runs.map(\.after))), "
                    + "main thread \(spread(runs.map(\.cpu))), slide's time started \(spread(runs.map(\.start))), "
                    + "first moved frame \(spread(runs.map(\.moved)))"
            }
        }

        /// The main thread's CPU time so far, in seconds.
        private static func mainThreadCPU() -> Double {
            var time = timespec()
            clock_gettime(CLOCK_THREAD_CPUTIME_ID, &time)
            return Double(time.tv_sec) + Double(time.tv_nsec) / 1e9
        }
    }
#endif
