import Foundation

extension Diagnostics {
    /// The previous run's last line, then this launch, then a fresh record for this run.
    @MainActor static func began() {
        launchAt = .now
        becameActive = false
        health.withLock { $0 = SessionHealth(build: ProblemReport.appVersion.build) }
        let previous = PreviousRun.read(beside: folder)
        let since =
            previous.map { Int((Date.now.timeIntervalSince($0.heartbeat) * 1000).rounded()) } ?? -1
        let buildNow = PreviousRun.plain(ProblemReport.appVersion.build)
        let osNow = PreviousRun.os
        Trace.event(
            "launch.previous",
            Trace.fields(
                "phase=\(previous?.phase ?? "none")",
                "since_hb_ms=\(max(since, -1))",
                "memory_warning=\(previous?.memoryWarning ?? false)",
                "terminate=\(previous?.terminate ?? false)",
                "build_then=\(PreviousRun.plain(previous?.build ?? ""))",
                "build_now=\(buildNow)",
                "os_then=\(previous?.os.isEmpty == false ? previous!.os : "0.0")",
                "os_now=\(osNow)",
                "boot_same=\(previous.map { abs($0.boot - PreviousRun.boot) < 2 } ?? false)",
                "mem_mb=\(PreviousRun.oneDecimal(previous?.memMb ?? 0))",
                "crash=\(PreviousRun.crashWord(CrashReports.previousRun))"))
        let opener =
            ProcessInfo.processInfo.environment["ActivePrewarm"] != nil ? "prewarm" : launchOpener
        Trace.event("launch.this", "opener=\(opener) state=\(launchState)")
        run = PreviousRun.Record(
            phase: "active", heartbeat: .now, build: buildNow, os: osNow, boot: PreviousRun.boot,
            memMb: Double(ResourceSample.now().footprint) / 1_048_576)
        PreviousRun.write(run, beside: folder)
        work("launching")
    }

    /// Writes the last known phase, memory and heartbeat. Called on each phase change and each
    /// minute sample, so a kill without notice still leaves the last line.
    @MainActor static func heartbeat() {
        guard recorder.isOn else { return }
        run.heartbeat = .now
        run.memMb = Double(ResourceSample.now().footprint) / 1_048_576
        if run.build.isEmpty { run.build = ProblemReport.appVersion.build }
        if run.os.isEmpty { run.os = PreviousRun.os }
        if run.boot == 0 { run.boot = PreviousRun.boot }
        PreviousRun.write(run, beside: folder)
    }

    /// `session.summary`, refreshed while the app runs and when it leaves the foreground.
    @MainActor static func writeSummary() {
        guard recorder.isOn else { return }
        if let since = foregroundSince {
            health.withLock { $0.addForeground(Date.now.timeIntervalSince(since)) }
            foregroundSince = .now
        }
        var snapshot = health.withLock { $0 }
        if snapshot.build.isEmpty { snapshot.build = ProblemReport.appVersion.build }
        Trace.event("session.summary", snapshot.fields())
    }
}

extension PreviousRun {
    static func oneDecimal(_ value: Double) -> String { String(format: "%.1f", value) }
}
