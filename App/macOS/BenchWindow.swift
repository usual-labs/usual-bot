#if DEBUG && os(macOS)
    import AppKit

    /// What the benches share about their window. A window covered by others is drawn rarely, or
    /// not at all, and its work put off, so a bench there measures little of what you'd see.
    @MainActor enum BenchWindow {
        /// `USUALBOT_BENCH_FRONT=1`: floats the window above the others for the run, without making
        /// the app active, so the keyboard and pointer stay where they are.
        static func prepare(_ window: NSWindow) {
            guard ProcessInfo.processInfo.environment["USUALBOT_BENCH_FRONT"] == "1" else { return }
            window.level = .floating
            window.orderFrontRegardless()
        }

        /// The results' first line: whether the window could be seen as the run ended.
        static func note(_ window: NSWindow?) -> String {
            window?.occlusionState.contains(.visible) == true ? "window visible" : "window covered: results are low"
        }
    }
#endif
