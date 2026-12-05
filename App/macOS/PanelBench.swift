#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import QuartzCore

    /// `USUALBOT_PANEL_BENCH=<file>`: opens two other chats and comes back, so the Mac keeps three
    /// built as you would, then opens and closes the profile panel twenty times, as a click on the
    /// Bot's name does. For each it writes how long the first frame took, the longest gap between
    /// frames, and the main thread's CPU time in the second after. Then the app quits.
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
                let others = agents.filter { $0 != shown }.prefix(2)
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

        private static let toggles = 20
        /// The slide is 0.4 s; this leaves time for what it sets off.
        private static let settle: CFTimeInterval = 1
        /// What the profile's state is stored in (`ContactsSplitView`); a click on the name sets it.
        private static let profileKey = "showsProfile"
        private let path: String
        private var link: CADisplayLink?
        private var toggledAt: CFTimeInterval?
        private var cpuAtToggle: Double = 0
        private var lastFrame: CFTimeInterval = 0
        private var firstFrame: CFTimeInterval?
        private var longest: CFTimeInterval = 0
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
            link = view.displayLink(target: self, selector: #selector(frame(_:)))
            link?.add(to: .main, forMode: .common)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.next() }
        }

        private func next() {
            guard step < Self.toggles else {
                try?
                    (([BenchWindow.note(NSApp.windows.first(where: \.isVisible))] + lines).joined(separator: "\n")
                    + "\n").write(toFile: path, atomically: true, encoding: .utf8)
                exit(0)
            }
            let opening = step % 2 == 0
            step += 1
            firstFrame = nil
            longest = 0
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
            if firstFrame == nil {
                firstFrame = now - toggledAt
            } else {
                longest = max(longest, now - lastFrame)
            }
            guard now - toggledAt >= Self.settle, let firstFrame else { return }
            lines[lines.count - 1] += String(
                format: " first frame %.0f ms, longest gap %.0f ms, main thread %.0f ms", firstFrame * 1000,
                longest * 1000, (Self.mainThreadCPU() - cpuAtToggle) * 1000)
            self.toggledAt = nil
            next()
        }

        /// The main thread's CPU time so far, in seconds.
        private static func mainThreadCPU() -> Double {
            var time = timespec()
            clock_gettime(CLOCK_THREAD_CPUTIME_ID, &time)
            return Double(time.tv_sec) + Double(time.tv_nsec) / 1e9
        }
    }
#endif
