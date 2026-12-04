#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import QuartzCore

    /// `USUALBOT_REPLY_BENCH=<file>`, with the demo: opens two other chats and comes back, so the Mac
    /// keeps three built, then waits as long as a turn takes, for what the app spends with nothing
    /// arriving, and plays replies as a busy gateway sends them (`playBenchTurn`): into the open
    /// chat, into the two kept behind it, into all three at once, and into two chats that aren't
    /// kept, which only the sidebar shows. For each it writes the main thread's CPU time, how
    /// much it overran its frames, and the longest gap between frames. Then the app quits.
    ///
    /// Behind other windows macOS draws at about 30 fps, so the frame times there are coarse; the
    /// CPU time isn't affected.
    @MainActor final class ReplyBench: NSObject {
        private static var running: ReplyBench?

        static func startIfAsked(model: AppModel) {
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_REPLY_BENCH"], !path.isEmpty else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                let defaults = UserDefaults.standard
                let agents = model.contacts.filter { $0.kind == .agent }
                guard
                    let shown = agents.first(where: { $0.id == defaults.string(forKey: AppModel.selectedContactKey) })
                        ?? agents.first, agents.count >= 5
                else {
                    try? "needs the demo's Bots\n".write(toFile: path, atomically: true, encoding: .utf8)
                    exit(1)
                }
                let rest = agents.filter { $0.id != shown.id }
                let kept = Array(rest.prefix(2))
                let elsewhere = Array(rest.dropFirst(2).prefix(2))
                for (index, contact) in (kept + [shown]).enumerated() {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(index)) {
                        defaults.set(contact.id, forKey: AppModel.selectedContactKey)
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(kept.count + 1)) {
                    let threads = { (contacts: [Contact]) in contacts.map { model.thread(for: $0) } }
                    running = ReplyBench(
                        path: path,
                        runs: [
                            ("idle", []), ("open", threads([shown])), ("kept", threads(kept)),
                            ("open and kept", threads([shown] + kept)), ("not kept", threads(elsewhere)),
                        ])
                    running?.start()
                }
            }
        }

        private static let rounds = 2
        private let path: String
        private let runs: [(name: String, threads: [ChatThread])]
        private var link: CADisplayLink?
        private var lastFrame: CFTimeInterval = 0
        private var measuring = false
        private var overrun: CFTimeInterval = 0
        private var longest: CFTimeInterval = 0
        private var lines: [String] = []

        private init(path: String, runs: [(name: String, threads: [ChatThread])]) {
            self.path = path
            self.runs = runs
        }

        private func start() {
            guard let view = NSApp.windows.first(where: \.isVisible)?.contentView else {
                try? "no window\n".write(toFile: path, atomically: true, encoding: .utf8)
                exit(1)
            }
            if let window = view.window { BenchWindow.prepare(window) }
            link = view.displayLink(target: self, selector: #selector(frame(_:)))
            link?.add(to: .main, forMode: .common)
            Task {
                for round in 1...Self.rounds {
                    for run in runs { await measure("\(run.name) \(round)", run.threads) }
                }
                try?
                    (([BenchWindow.note(NSApp.windows.first(where: \.isVisible))] + lines).joined(separator: "\n")
                    + "\n").write(toFile: path, atomically: true, encoding: .utf8)
                exit(0)
            }
        }

        private func measure(_ name: String, _ threads: [ChatThread]) async {
            try? await Task.sleep(for: .seconds(1))
            overrun = 0
            longest = 0
            lastFrame = CACurrentMediaTime()
            let began = lastFrame
            let cpu = Self.mainThreadCPU()
            measuring = true
            // With no chats, as long as a turn takes: what the app spends anyway.
            if threads.isEmpty { try? await Task.sleep(for: .seconds(5.9)) }
            await withTaskGroup(of: Void.self) { group in
                for thread in threads {
                    group.addTask { await thread.playBenchTurn("Where does the migration stand?") }
                }
            }
            measuring = false
            lines.append(
                String(
                    format: "%@: %.1f s, main thread %.0f ms, overran frames by %.0f ms, longest gap %.0f ms", name,
                    CACurrentMediaTime() - began, (Self.mainThreadCPU() - cpu) * 1000, overrun * 1000,
                    longest * 1000))
        }

        @objc private func frame(_ link: CADisplayLink) {
            let now = CACurrentMediaTime()
            defer { lastFrame = now }
            guard measuring else { return }
            overrun += max(0, now - lastFrame - link.duration * 1.5)
            longest = max(longest, now - lastFrame)
        }

        /// The main thread's CPU time so far, in seconds.
        private static func mainThreadCPU() -> Double {
            var time = timespec()
            clock_gettime(CLOCK_THREAD_CPUTIME_ID, &time)
            return Double(time.tv_sec) + Double(time.tv_nsec) / 1e9
        }
    }
#endif
