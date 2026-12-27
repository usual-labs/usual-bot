import Foundation
import MetricKit

extension Notification.Name {
    /// A crash report was written, offered, or deleted: the chat list and Settings read again.
    public static let crashReportsChanged = Notification.Name("UsualBot.crashReportsChanged")
}

/// Crash reports kept by default on this device. A second MetricKit subscriber, always on
/// (whether Record diagnostics is on or not), keeps crash diagnostics only. Nothing is sent
/// anywhere: the person shares the file themselves.
public enum CrashReports {
    /// Settings › Diagnostics › Keep crash reports. Unset means on.
    public static let keepKey = "crashReports.keep"
    public static let keptDays = CrashReportStore.keptDays
    public static let keptCount = CrashReportStore.keptCount

    static let defaultFolder = URL.applicationSupportDirectory
        .appending(path: Bundle.main.bundleIdentifier ?? "UsualBot", directoryHint: .isDirectory)
        .appending(path: "Crash Reports", directoryHint: .isDirectory)

    /// Replaced by tests and by the demo, before `start`.
    nonisolated(unsafe) static var store = CrashReportStore(folder: defaultFolder)
    nonisolated(unsafe) private static var subscriber: CrashMetricSubscriber?
    nonisolated(unsafe) private static var started = false
    nonisolated(unsafe) private static var retryPast = false
    nonisolated(unsafe) private static var defaults: UserDefaults = .standard
    nonisolated(unsafe) private static var build = ProblemReport.appVersion.build
    /// The app asked for the Go runtime's crash messages (`captureGoOutput`).
    nonisolated(unsafe) private static var wantsGoOutput = false
    /// The standard error before it went to the file, to put back when keeping is turned off.
    nonisolated(unsafe) private static var savedStandardError: Int32?
    /// Empties the file when it passes `goOutputCap` (`trimGoOutput`).
    nonisolated(unsafe) private static var goOutputTrim: DispatchSourceTimer?
    /// The file takes the whole app's standard error for the whole run; a Go crash is its end.
    static let goOutputCap: off_t = 256 << 10

    public static var keeps: Bool {
        if defaults.object(forKey: keepKey) == nil { return true }
        return defaults.bool(forKey: keepKey)
    }

    public static var previousRun: CrashPreviousRun { store.previousRun }

    /// At launch, after protected data is available: prune, read the marker, subscribe.
    @MainActor public static func start(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        store.keep = keeps
        let version = ProblemReport.appVersion
        build = version.build
        store.launch(build: version.build)
        started = true
        subscribe()
        beginGoOutput()
        notify()
    }

    /// Sends the standard error to a file in Crash Reports, where the Go runtime writes why it
    /// aborted the app (built-in Tailscale), so the next launch adds that to the crash's report
    /// (`GoCrash`). Call before the first Tailscale node starts. Waits for `start`, which reduces
    /// the last run's file first; follows Keep crash reports. A standard error that is a terminal,
    /// Xcode's console, is left alone.
    @MainActor public static func captureGoOutput() {
        wantsGoOutput = true
        if started { beginGoOutput() }
    }

    private static func beginGoOutput() {
        guard wantsGoOutput, keeps, savedStandardError == nil, !store.isDemo, isatty(2) == 0 else { return }
        try? FileManager.default.createDirectory(at: store.folder, withIntermediateDirectories: true)
        var url = store.goOutputURL
        let file = open(url.path(percentEncoded: false), O_WRONLY | O_CREAT | O_TRUNC | O_APPEND, 0o600)
        guard file >= 0 else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        let saved = dup(2)
        if saved >= 0, dup2(file, 2) >= 0 { savedStandardError = saved } else if saved >= 0 { close(saved) }
        close(file)
        guard savedStandardError != nil else { return }
        let timer = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
        timer.schedule(deadline: .now() + 60, repeating: 60, leeway: .seconds(10))
        timer.setEventHandler { trimGoOutput() }
        timer.resume()
        goOutputTrim = timer
    }

    /// Empties the file past the cap. It's opened to append, so what Go writes next starts it
    /// again, and a crash written after that is whole.
    static func trimGoOutput(_ descriptor: Int32 = 2) {
        var info = stat()
        guard fstat(descriptor, &info) == 0, info.st_size > goOutputCap else { return }
        ftruncate(descriptor, 0)
    }

    private static func endGoOutput() {
        guard let saved = savedStandardError else { return }
        goOutputTrim?.cancel()
        goOutputTrim = nil
        dup2(saved, 2)
        close(saved)
        savedStandardError = nil
        try? FileManager.default.removeItem(at: store.goOutputURL)
    }

    /// Demo: a folder of its own, never the real Crash Reports.
    public static func useDemoFolder(_ folder: URL) {
        store = CrashReportStore(folder: folder)
        store.isDemo = true
        store.keep = true
    }

    /// One made-up, already redacted report, for `--demo-crash-report`.
    public static func plantDemoReport(at date: Date) {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss Z"
        let stamp = formatter.string(from: date)
        let version = ProblemReport.appVersion
        let payload: [String: Any] = [
            "timeStampBegin": stamp,
            "timeStampEnd": stamp,
            "crashDiagnostics": [
                [
                    "callStackTree": [
                        "callStackPerThread": true,
                        "callStacks": [
                            [
                                "threadAttributed": true,
                                "callStackRootFrames": [
                                    [
                                        "binaryName": "UsualBot",
                                        "binaryUUID": "00000000-0000-0000-0000-000000000001",
                                        "address": 4_294_967_296,
                                        "offsetIntoBinaryTextSegment": 256,
                                        "sampleCount": 1,
                                    ]
                                ],
                            ]
                        ],
                    ],
                    "diagnosticMetaData": [
                        "appVersion": version.version,
                        "appBuildVersion": version.build,
                        "osVersion": "macOS 26.0",
                        "deviceType": "Mac15,6",
                        "platformArchitecture": "arm64",
                        "bundleIdentifier": "example.usualbot",
                        "isTestFlightApp": false,
                        "exceptionType": 1,
                        "exceptionCode": 0,
                        "signal": 11,
                    ],
                ]
            ],
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return }
        store.keep(payload: data, appVersion: version.version, appBuild: version.build)
        notify()
    }

    @MainActor public static func launched() {
        guard started else { return }
        store.markStarted(build: build)
    }

    @MainActor public static func quit() {
        guard started else { return }
        store.markQuit(build: build)
    }

    @MainActor public static func setKeep(_ on: Bool, defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaults.set(on, forKey: keepKey)
        store.keep = on
        if on {
            subscribe()
            beginGoOutput()
        } else {
            unsubscribe()
            endGoOutput()
        }
        notify()
    }

    public static func card() -> CrashKeptReport? { store.card() }

    public static func keptReports() -> [CrashKeptReport] { store.keptReports() }

    public static func beginOffering(_ id: String) { store.beginOffering(id) }

    public static func markAllOffered() {
        store.markAllOffered()
        notify()
    }

    public static func shareCopy(of report: CrashKeptReport) throws -> URL {
        try store.shareCopy(of: report)
    }

    public static func shareFileName(crashedAt: Date, timeZone: TimeZone = .current) -> String {
        CrashReportStore.shareFileName(crashedAt: crashedAt, timeZone: timeZone)
    }

    public static func deleteAll() {
        // The file goes with the folder; a new one keeps catching this run's output.
        let capturing = savedStandardError != nil
        endGoOutput()
        store.deleteAll()
        if capturing { beginGoOutput() }
        notify()
    }

    /// Tests: a payload as MetricKit would deliver it.
    static func receive(payload json: Data) {
        let version = ProblemReport.appVersion
        let wrote = store.keep(payload: json, appVersion: version.version, appBuild: version.build)
        if !wrote { retryPast = true }
        notify()
    }

    /// After protected data is available, pick up payloads that couldn't be written while locked.
    @MainActor public static func retryPastPayloads() {
        guard retryPast else { return }
        retryPast = false
        for payload in MXMetricManager.shared.pastDiagnosticPayloads {
            receive(payload: payload.jsonRepresentation())
        }
    }

    @MainActor private static func subscribe() {
        guard keeps, subscriber == nil else { return }
        let next = CrashMetricSubscriber { json in
            receive(payload: json)
        } failed: {
            retryPast = true
        }
        next.start()
        subscriber = next
        if retryPast { retryPastPayloads() }
    }

    @MainActor private static func unsubscribe() {
        subscriber?.stop()
        subscriber = nil
    }

    static func notify() {
        NotificationCenter.default.post(name: .crashReportsChanged, object: nil)
    }
}

/// Crash diagnostics only. Metrics, hangs, CPU and disk stay with `MetricReports` while recording.
final class CrashMetricSubscriber: NSObject, MXMetricManagerSubscriber, @unchecked Sendable {
    private let received: @Sendable (Data) -> Void
    private let failed: @Sendable () -> Void
    private var subscribed = false

    init(received: @escaping @Sendable (Data) -> Void, failed: @escaping @Sendable () -> Void) {
        self.received = received
        self.failed = failed
    }

    @MainActor func start() {
        guard !subscribed else { return }
        subscribed = true
        MXMetricManager.shared.add(self)
        for payload in MXMetricManager.shared.pastDiagnosticPayloads {
            received(payload.jsonRepresentation())
        }
    }

    @MainActor func stop() {
        guard subscribed else { return }
        subscribed = false
        MXMetricManager.shared.remove(self)
    }

    func didReceive(_ payloads: [MXMetricPayload]) {}

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for payload in payloads { received(payload.jsonRepresentation()) }
    }
}
