import Foundation
import os

/// Settings › Diagnostics: while on, every `Trace` line also goes to a file on this device
/// (`DiagnosticsRecorder`), with main-thread stalls (`StallWatch`), a resource sample once a
/// minute and at each stall, Apple's MetricKit reports, and marks the person makes when something
/// felt slow. Nothing is sent anywhere: the person exports the folder and shares it themselves.
///
/// Off by default. Off, nothing is buffered, written or timed: `Trace` checks one lock.
public enum Diagnostics {
    /// The switch, in `UserDefaults`.
    public static let recordKey = "diagnostics.record"
    /// Set while a launch that records is starting, cleared at its first frame (`launched`): still
    /// set at the next launch, that one never finished starting.
    static let startingKey = "diagnostics.starting"
    /// Recording was turned off because the app didn't start with it on; Settings says so.
    public static let turnedOffKey = "diagnostics.turnedOffAtLaunch"
    public static let keptDays = 7
    public static let keptBytes: Int64 = 200 * 1_000_000

    /// Under the bundle's own name: an unsandboxed Debug build shares Application Support with
    /// everything else the developer runs.
    static let defaultFolder = URL.applicationSupportDirectory
        .appending(path: Bundle.main.bundleIdentifier ?? "UsualBot", directoryHint: .isDirectory)
        .appending(path: "Diagnostics", directoryHint: .isDirectory)
    /// Replaced only by tests, before recording starts, to write somewhere of their own. Every
    /// `Trace` line reads it, from any thread, so a replaced one is kept for the process's life:
    /// freed, a line read on another thread as it was swapped used a freed recorder, and
    /// HermesKit's test process died of it (December 2026). The app never replaces it.
    nonisolated(unsafe) static var recorder = DiagnosticsRecorder(folder: defaultFolder, header: { header() }) {
        didSet { replaced.withLock { $0.append(oldValue) } }
    }
    private static let replaced = OSAllocatedUnfairLock(initialState: [DiagnosticsRecorder]())
    static var folder: URL { recorder.folder }

    /// Settings the app adds to each file's first line, such as `zoom` and `appearance`. Called
    /// on the writer's queue, so it reads `UserDefaults`, which is safe there.
    private static let headerSettings = OSAllocatedUnfairLock<@Sendable () -> [String: String]>(
        initialState: { [:] })

    public static var isRecording: Bool { recorder.isOn }

    /// A `Trace` line, while recording.
    static func record(_ line: String, at date: Date) {
        guard recorder.isOn else { return }
        recorder.record(line, at: date, sinceLaunch: Trace.milliseconds(since: Trace.launched))
        let name = String(line.prefix { $0 != " " })
        recent.withLock { names in
            names.append((date, name))
            if names.count > 5 { names.removeFirst(names.count - 5) }
        }
        if name == "ui.chat_open" { health.withLock { $0.chat() } }
        if name == "turn.first_text" { health.withLock { $0.reply() } }
        if name == "turn.submit" || name == "turn.start" { workPhase.withLock { $0 = "streaming" } }
        if name == "turn.complete" || name == "turn.failed" { workPhase.withLock { $0 = "idle" } }
    }

    /// A diagnostics-only line, while recording. Off, this returns at once and the fields are
    /// not built.
    public static func note(_ name: String, _ fields: @autoclosure () -> String = "") {
        guard recorder.isOn else { return }
        Trace.verbose(name, fields())
    }

    /// When the last dictation phase was noted, so the next says how long the gap was.
    private static let dictationAt = OSAllocatedUnfairLock(initialState: Date.now)

    /// One dictation phase, with the milliseconds since the previous one (`start` is 0).
    public static func dictationPhase(_ phase: String) {
        guard recorder.isOn else { return }
        let now = Date.now
        let ms = dictationAt.withLock { previous -> Int in
            let gap = phase == "start" ? 0 : Int((now.timeIntervalSince(previous) * 1000).rounded())
            previous = now
            return max(0, gap)
        }
        note("dictation.phase", "phase=\(phase) ms=\(ms)")
    }

    /// The last few lines' names, for a stall's or a mark's context: `verbose` lines aren't in
    /// `Trace.recent`.
    private static let recent = OSAllocatedUnfairLock(initialState: [(at: Date, name: String)]())

    // MARK: - On and off

    /// At launch: starts recording if Settings left it on. `settings` gives the settings each
    /// file's first line carries.
    @MainActor public static func restore(
        settings: @escaping @Sendable () -> [String: String] = { [:] }, defaults: UserDefaults = .standard
    ) {
        headerSettings.withLock { $0 = settings }
        guard defaults.bool(forKey: recordKey) else { return }
        // The last launch recorded and never reached its first frame: recording comes back off,
        // so a fault in it can't keep the app from opening.
        if defaults.bool(forKey: startingKey) {
            defaults.set(false, forKey: startingKey)
            defaults.set(false, forKey: recordKey)
            defaults.set(true, forKey: turnedOffKey)
            Trace.event("diag.turned_off", "reason=launch")
            return
        }
        defaults.set(true, forKey: startingKey)
        // Handed to the preferences daemon before recording starts: a write still waiting in this
        // process when it's killed is lost, and with it the guard.
        defaults.synchronize()
        start(launch: true)
    }

    /// The app drew its first frame: the launch finished starting.
    @MainActor public static func launched(defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: startingKey)
        settleLaunch()
    }

    /// One `launch.this` per process, once the opener and the application state are known.
    @MainActor public static func settleLaunch() {
        guard recorder.isOn, !loggedThis else { return }
        loggedThis = true
        if ProcessInfo.processInfo.environment["ActivePrewarm"] != nil { launchOpener = "prewarm" }
        if launchOpener == "unknown" { launchOpener = launchState == "background" ? "checkin" : "person" }
        if launchState == "unknown" { launchState = "active" }
        Trace.event("launch.this", "opener=\(launchOpener) state=\(launchState)")
    }

    /// The switch in Settings.
    @MainActor public static func setRecording(_ on: Bool, defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: recordKey)
        defaults.removeObject(forKey: turnedOffKey)
        if on { start(launch: false) } else { stop() }
    }

    /// The parts of the app that watch only while recording: frames, scrolling, typing, menus.
    /// Each hears `true` when recording starts and `false` when it stops.
    @MainActor public static var watchers: [(Bool) -> Void] = []
    /// UsualUI's counts since the last sample, and what's loaded: `row_bodies=… kept=… rows=…`.
    @MainActor public static var sampleFields: (() -> String)?
    /// Rows built in the open chat, and row bodies since launch: what a stall says it was doing.
    @MainActor public static var stallCounts: (() -> (built: Int, bodies: Int))?
    /// Last counts `stallCounts` gave, readable off the main thread when a hang is still going.
    private static let cachedCounts = OSAllocatedUnfairLock(initialState: (built: 0, bodies: 0))
    /// `launching`, `opening`, `streaming`, `returning`, `keyboard`, `dictation`, `call`, `idle`.
    private static let workPhase = OSAllocatedUnfairLock(initialState: "idle")
    /// What opened this launch, set by the app before recording starts: `person`, `push`,
    /// `checkin`, `prewarm` or `unknown`.
    nonisolated(unsafe) public static var launchOpener = "unknown"
    /// The application state at launch: `active`, `inactive` or `background`.
    nonisolated(unsafe) public static var launchState = "unknown"
    static let health = OSAllocatedUnfairLock(initialState: SessionHealth())
    @MainActor static var foregroundSince: Date?
    @MainActor static var run = PreviousRun.Record()
    @MainActor static var launchAt: Date?
    @MainActor static var becameActive = false
    /// `launch.this` has been written for this process.
    @MainActor static var loggedThis = false
    /// When Load earlier was pressed, for the milliseconds until the rows are placed.
    @MainActor static var earlierAt: Date?
    /// Writes what only memory holds, such as the last frames' gaps, around a stall or a mark.
    @MainActor public static var aroundStall: (() -> Void)?

    /// Something moves on screen (a reply's words, scrolling, typing): UsualUI times the frames
    /// for a moment (`FrameWatch`).
    @MainActor public static var moving: (() -> Void)?
    /// Logs `name` and its fields with the time to the frame that shows what this turn changed
    /// (UsualUI's `FrameMark.untilFrame`).
    @MainActor public static var untilFrame: ((String, String) -> Void)?

    @MainActor private static var stalls: StallWatch?
    @MainActor private static var sampler: DispatchSourceTimer?
    @MainActor private static var lastSample: ResourceSample?
    @MainActor private static var metrics: MetricReports?

    @MainActor private static func start(launch: Bool) {
        guard !recorder.isOn else { return }
        recorder.start()
        Trace.event("diag.start", "since_exec_ms=\(sinceExec)")
        if launch { began() } else { freshRun() }
        let stalls = StallWatch(stalled: stalled) { length in
            health.withLock { $0.hang() }
            Trace.event("perf.hang", Trace.fields("ms=\(Trace.milliseconds(length))", "ongoing=true", context))
        }
        stalls.start()
        self.stalls = stalls
        lastSample = ResourceSample.now()
        let sampler = DispatchSource.makeTimerSource(queue: .main)
        sampler.schedule(deadline: .now() + 60, repeating: 60, leeway: .seconds(10))
        sampler.setEventHandler { MainActor.assumeIsolated { sample("minute") } }
        sampler.resume()
        self.sampler = sampler
        let metrics = MetricReports(folder: folder) { kind in Trace.event("diag.metrickit", "kind=\(kind)") }
        metrics.start()
        self.metrics = metrics
        for watcher in watchers { watcher(true) }
    }

    @MainActor private static func stop() {
        guard recorder.isOn else { return }
        for watcher in watchers { watcher(false) }
        writeSummary()
        Trace.event("diag.stop")
        stalls?.stop()
        stalls = nil
        sampler?.cancel()
        sampler = nil
        lastSample = nil
        metrics?.stop()
        metrics = nil
        recorder.stop()
        PreviousRun.remove(beside: folder)
        SessionHealth.removeLive(beside: folder)
    }

    /// Counts since the last sample, by name (`presence_sent`), while recording.
    private static let counts = OSAllocatedUnfairLock(initialState: [String: Int]())
    /// Named here so a sample says 0 rather than leaving them out.
    private static let countedNames = ["presence_sent", "presence_failed"]

    /// One more `name` for the next sample.
    public static func count(_ name: String) {
        guard recorder.isOn else { return }
        counts.withLock { $0[name, default: 0] += 1 }
    }

    private static func takeCounts() -> String {
        let taken = counts.withLock { counts in
            defer { counts = [:] }
            return counts
        }
        let names = Set(countedNames).union(taken.keys).sorted()
        return names.map { "\($0)=\(taken[$0] ?? 0)" }.joined(separator: " ")
    }

    /// The app became active or stopped being: `StallWatch` drops the turn and pauses its
    /// watchdog while inactive.
    @MainActor public static func appActive(_ isActive: Bool) {
        stalls?.active(isActive)
        phase(isActive ? "active" : "inactive")
        if isActive {
            if !becameActive, let launchAt {
                becameActive = true
                note("launch.active", "ms=\(Int((Date.now.timeIntervalSince(launchAt) * 1000).rounded()))")
            } else {
                work("returning")
            }
            if foregroundSince == nil { foregroundSince = .now }
        } else if let since = foregroundSince {
            health.withLock { $0.addForeground(Date.now.timeIntervalSince(since)) }
            foregroundSince = nil
            keepSummary()
        }
    }

    /// `active`, `inactive` or `background`: written durably as it changes.
    @MainActor public static func phase(_ name: String) {
        guard recorder.isOn else { return }
        run.phase = name
        heartbeat()
        if name == "background" { writeSummary() }
    }

    /// A memory warning arrived: the previous-run record keeps it.
    @MainActor public static func memoryWarning() {
        guard recorder.isOn else { return }
        run.memoryWarning = true
        heartbeat()
    }

    /// The system asked the app to terminate.
    @MainActor public static func askedToTerminate() {
        guard recorder.isOn else { return }
        run.terminate = true
        run.phase = "background"
        heartbeat()
        writeSummary()
    }

    /// What the app is doing, for a stall's line. A fixed set of names.
    public static func work(_ name: String) {
        guard recorder.isOn else { return }
        workPhase.withLock { $0 = name }
    }

    /// Writes what's waiting: the app went inactive, or `wait`, it's quitting.
    public static func flush(wait: Bool = false) {
        guard recorder.isOn else { return }
        recorder.flush(wait: wait)
    }

    // MARK: - What's on screen

    private struct Context {
        var screen = "none"
        /// The chat's ID, made a tag only when a line needs it.
        var chat: String?
        var sheets: [String] = []
        /// The Mac's key window, when it's one of the app's other windows (Settings, Routines).
        var window: String?
    }

    private static let shown = OSAllocatedUnfairLock(initialState: Context())

    /// The window's place: `list`, `chat`, `room`, `settings`; `chat` the open chat's ID.
    public static func showing(_ screen: String, chat: String? = nil) {
        shown.withLock {
            $0.screen = screen
            $0.chat = chat
        }
    }

    /// A Mac window named `name` became key or stopped being: a window merely open behind the
    /// main one isn't what a stall happened in.
    public static func window(_ name: String, key: Bool) {
        shown.withLock { context in
            if key {
                context.window = name
            } else if context.window == name {
                context.window = nil
            }
        }
    }

    /// A sheet, panel or window named `name` opened or closed over the window.
    public static func sheet(_ name: String, open: Bool) {
        shown.withLock { context in
            if open {
                context.sheets.append(name)
            } else if let index = context.sheets.lastIndex(of: name) {
                context.sheets.remove(at: index)
            }
        }
        Trace.verbose(open ? "ui.sheet" : "ui.sheet_close", "name=\(name)")
    }

    /// `screen=… chat=… sheet=… last=…`: what a stall or a mark happened in, with the names of
    /// the last few events before it.
    static var context: String {
        let shown = shown.withLock { $0 }
        let now = Date.now
        let recent = recent.withLock { $0 }.filter { now.timeIntervalSince($0.at) <= 10 }
        let last = recent.suffix(5)
        let counts = cachedCounts.withLock { $0 }
        return Trace.fields(
            "screen=\(shown.sheets.last == nil ? shown.screen : "sheet")",
            shown.chat.map { "chat=\(Trace.tag($0))" } ?? "",
            shown.sheets.last.map { "sheet=\($0)" } ?? "", shown.window.map { "window=\($0)" } ?? "",
            "phase=\(workPhase.withLock { $0 })",
            "built=\(counts.built)", "row_bodies=\(counts.bodies)",
            last.isEmpty ? "" : "last=" + last.map(\.name).joined(separator: ","),
            "ages="
                + (last.isEmpty
                    ? "0"
                    : last.map { String(Int((now.timeIntervalSince($0.at) * 1000).rounded())) }.joined(separator: ",")))
    }

    /// Reads UsualUI's counts into the cache a stall's line uses. Main thread, at a stall or a sample.
    @MainActor static func takeStallCounts() {
        guard let counts = stallCounts?() else { return }
        cachedCounts.withLock { $0 = counts }
        health.withLock { $0.noteBuilt(counts.built) }
    }

    // MARK: - Stalls, samples and marks

    @MainActor private static func stalled(_ length: Duration) {
        let ms = Trace.milliseconds(length)
        health.withLock { $0.stall(ms) }
        takeStallCounts()
        Trace.event("perf.stall", Trace.fields("ms=\(ms)", context))
        sample("stall")
        aroundStall?()
    }

    /// The process's CPU since the last sample, its memory and threads, and the app's counts.
    @MainActor static func sample(_ reason: String) {
        takeStallCounts()
        let now = ResourceSample.now()
        // The minute's own: how much of it the main thread spent in turns, and the counts.
        var minute = ""
        if reason == "minute" {
            let busy = stalls?.takeBusy() ?? (.zero, 0)
            minute = Trace.fields("busy_ms=\(Trace.milliseconds(busy.busy)) turns=\(busy.turns)", takeCounts())
        }
        Trace.event(
            "perf.sample",
            Trace.fields("reason=\(reason)", now.fields(since: lastSample), minute, sampleFields?() ?? ""))
        lastSample = now
        health.withLock { $0.noteMemory(Double(now.footprint) / 1_048_576) }
        if reason == "minute" {
            heartbeat()
            keepSummary()
        }
    }

    /// The person says this felt slow: the same context as a stall, then everything on disk.
    @MainActor public static func mark() {
        guard isRecording else { return }
        Trace.event("perf.mark", context)
        sample("mark")
        aroundStall?()
        flush()
    }

    /// Milliseconds since the process started, before `Trace` was first touched too.
    static var sinceExec: Int {
        guard let start = ResourceSample.processStart() else { return -1 }
        return Int((Date.now.timeIntervalSince(start) * 1000).rounded())
    }

    // MARK: - The folder

    public struct Usage: Equatable, Sendable {
        public var bytes: Int64
        /// When the oldest file kept was written; `nil` with none.
        public var oldest: Date?

        public init(bytes: Int64, oldest: Date?) {
            self.bytes = bytes
            self.oldest = oldest
        }
    }

    /// The folder's size and its oldest file. Reads the disk: call it off the main thread.
    public static func usage() -> Usage {
        let usage = recorder.usage()
        return Usage(bytes: usage.bytes, oldest: usage.oldest)
    }

    /// Every file, in a zip in `directory`, named for today: what the person shares.
    public static func export(to directory: URL) throws -> URL {
        try recorder.withFilesWritten { folder in
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try SessionHealth.summaries(in: folder, live: SessionHealth.liveURL(beside: folder))
                .write(to: folder.appending(path: "summary.json"))
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let name = "Usual Bot Diagnostics \(DiagnosticsRecorder.fileStamp(.now)).zip"
            let destination = directory.appending(path: name)
            var failure: NSError?
            var copyError: (any Error)?
            // `.forUploading` hands over a zip of the folder, made by the system.
            NSFileCoordinator().coordinate(readingItemAt: folder, options: .forUploading, error: &failure) { zip in
                do {
                    try? FileManager.default.removeItem(at: destination)
                    try FileManager.default.copyItem(at: zip, to: destination)
                } catch {
                    copyError = error
                }
            }
            if let failure { throw failure }
            if let copyError { throw copyError }
            return destination
        }
    }

    /// Takes away every file; while recording, a new one starts.
    public static func deleteAll() {
        recorder.deleteAll()
        PreviousRun.remove(beside: folder)
        SessionHealth.removeLive(beside: folder)
    }

    /// Load earlier was pressed.
    @MainActor public static func earlierPress() {
        guard recorder.isOn else { return }
        earlierAt = .now
        note("chat.earlier", "stage=press")
    }

    /// The earlier rows are in and placed.
    @MainActor public static func earlierPlaced(rows: Int) {
        guard recorder.isOn else { return }
        let ms = earlierAt.map { Int((Date.now.timeIntervalSince($0) * 1000).rounded()) } ?? 0
        earlierAt = nil
        note("chat.earlier", "stage=placed rows=\(rows) ms=\(max(0, ms))")
    }

    /// Tests: the health line from a made-up session, without running the app.
    static func summaryFields(_ health: SessionHealth) -> String { health.fields() }

    /// The first line of each file: the build, the device and the settings given at `restore`.
    private static func header() -> [String: String] {
        let version = ProblemReport.appVersion
        var fields = [
            "version": version.version, "build": version.build, "device": ProblemReport.device,
            "os": ProblemReport.system, "since_exec_ms": String(sinceExec),
        ]
        return fields.merging(headerSettings.withLock { $0 }()) { $1 }
    }
}
