#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import QuartzCore
    import UsualUI

    /// `USUALBOT_LOOK_BENCH=<file>`: opens up to seven other chats and comes back, as `PanelBench`
    /// does, then leaves the app and comes back twenty times (`USUALBOT_LOOK_BENCH_FLIPS`) without
    /// it coming to the front: `StandInActive` stands in for the window's active look and for
    /// whether you're at it, which is what macOS changes. For each it writes how long until the
    /// frame after was handed to the screen, the main thread's CPU time in the second after, and
    /// how many message rows ran their body; then the median and worst for leaving and coming back.
    /// Then the app quits. Not measured: what AppKit does itself (the window's own active look,
    /// the other app's window), and the app's own did-become-active handlers.
    @MainActor final class LookBench {
        private static var running: LookBench?

        static func startIfAsked(model: AppModel) {
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_LOOK_BENCH"], !path.isEmpty else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                let defaults = UserDefaults.standard
                let agents = model.contacts.filter { $0.kind == .agent }.map(\.id)
                let stored = defaults.string(forKey: AppModel.selectedContactKey)
                guard let shown = agents.first(where: { $0 == stored }) ?? agents.first else {
                    try? "no chat to open\n".write(toFile: path, atomically: true, encoding: .utf8)
                    return
                }
                // The chat on screen and seven before it are what the Mac keeps (`RecentChats`).
                let others = agents.filter { $0 != shown }.prefix(7)
                for (index, id) in (others + [shown]).enumerated() {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(index)) {
                        defaults.set(id, forKey: AppModel.selectedContactKey)
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Double(others.count + 1)) {
                    running = LookBench(path: path, model: model)
                    running?.next()
                }
            }
        }

        private static let flips =
            ProcessInfo.processInfo.environment["USUALBOT_LOOK_BENCH_FLIPS"].flatMap(Int.init) ?? 20
        /// Long enough for anything a flip puts off to have run.
        private static let settle: TimeInterval = 1
        private let path: String
        private let model: AppModel
        private var step = 0
        /// The flip's time to its frame, in ms.
        private var frame: Double = 0
        private var lines: [String] = []
        private var results: [(leaving: Bool, frame: Double, cpu: Double, rows: Int)] = []

        private init(path: String, model: AppModel) {
            self.path = path
            self.model = model
        }

        private func next() {
            guard step < Self.flips else {
                let note = "kept=\(PerfCounts.keptChats) shown=\(model.visibleContactID.map(Trace.tag) ?? "none")"
                try? ([note] + lines + summary).joined(separator: "\n").appending("\n")
                    .write(toFile: path, atomically: true, encoding: .utf8)
                exit(0)
            }
            let leaving = step % 2 == 0
            step += 1
            let start = CACurrentMediaTime()
            let cpu = Self.mainThreadCPU()
            let rows = PerfCounts.rowBodies
            frame = 0
            StandInActive.shared.active = !leaving
            FrameMark.afterCommit { [self] in frame = (CACurrentMediaTime() - start) * 1000 }
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.settle) { [self] in
                let used = (Self.mainThreadCPU() - cpu) * 1000
                let ran = PerfCounts.rowBodies - rows
                results.append((leaving, frame, used, ran))
                lines.append(
                    String(
                        format: "%@ frame %.1f ms, main thread %.1f ms, row bodies %d", leaving ? "leave" : "return",
                        frame, used, ran))
                next()
            }
        }

        private var summary: [String] {
            [true, false].map { leaving in
                let runs = results.filter { $0.leaving == leaving }
                func spread(_ values: [Double]) -> String {
                    let sorted = values.sorted()
                    guard let worst = sorted.last else { return "-" }
                    return String(format: "%.1f/%.1f", sorted[sorted.count / 2], worst)
                }
                return "\(leaving ? "leaving" : "returning") (median/worst): frame \(spread(runs.map(\.frame))) ms, "
                    + "main thread \(spread(runs.map(\.cpu))) ms, row bodies \(spread(runs.map { Double($0.rows) }))"
            }
        }

        private static func mainThreadCPU() -> Double {
            var time = timespec()
            clock_gettime(CLOCK_THREAD_CPUTIME_ID, &time)
            return Double(time.tv_sec) + Double(time.tv_nsec) / 1e9
        }
    }
#endif
