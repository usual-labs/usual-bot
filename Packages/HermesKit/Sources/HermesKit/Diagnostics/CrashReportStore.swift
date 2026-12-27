import CryptoKit
import Foundation
import os

/// Crash reports kept on this device: one redacted JSON file per crash, the run marker, the
/// offered IDs and the offering guard, all in one folder. Injected folder, clock and time zone
/// for tests.
final class CrashReportStore: @unchecked Sendable {
    static let keptDays = 30
    static let keptCount = 5
    static let markerName = "run"
    static let offeredName = "offered"
    static let offeringName = "offering"
    /// The Go runtime's standard error for this run (`CrashReports.captureGoOutput`).
    static let goOutputName = "go-output"
    /// The last run's Go crash, reduced, until its MetricKit report arrives.
    static let goCrashName = "go-crash.pending"
    /// A Go crash message ends the file; the rest is whatever the run wrote before it.
    static let goOutputTail = 1 << 20

    var goOutputURL: URL { folder.appending(path: Self.goOutputName) }

    let folder: URL
    private let clock: @Sendable () -> Date
    private let timeZone: TimeZone
    private let lock = OSAllocatedUnfairLock(initialState: State())

    private struct State {
        var previous: CrashPreviousRun = .unknown
        var keep = true
        var demo = false
    }

    init(
        folder: URL, clock: @escaping @Sendable () -> Date = { Date() }, timeZone: TimeZone = .current
    ) {
        self.folder = folder
        self.clock = clock
        self.timeZone = timeZone
    }

    var previousRun: CrashPreviousRun { lock.withLock { $0.previous } }
    var keep: Bool {
        get { lock.withLock { $0.keep } }
        set { lock.withLock { $0.keep = newValue } }
    }
    var isDemo: Bool {
        get { lock.withLock { $0.demo } }
        set { lock.withLock { $0.demo = newValue } }
    }

    /// Reads the marker, prunes, drops files that won't parse, then writes `running`.
    func launch(build: String) {
        createFolder()
        dropUnreadable()
        prune()
        reduceGoOutput()
        let found = readMarker()
        let previous = CrashRunMarker.previousRun(from: found)
        lock.withLock { $0.previous = previous }
        applyLoopGuard(previous: previous)
        forgetGoneOffered()
        writeMarker(.running(build: build))
    }

    func markStarted(build: String) {
        writeMarker(.started(build: build))
    }

    func markQuit(build: String) {
        writeMarker(.quit(build: build))
    }

    /// Writes one redacted file per crash. Returns whether every write succeeded.
    @discardableResult
    func keep(payload json: Data, appVersion: String, appBuild: String) -> Bool {
        guard keep else { return true }
        let previous = CrashRunMarker.reportPreviousRun(from: previousRun)
        let reports = CrashReportRedaction.reports(
            from: json, previousRun: previous, appVersion: appVersion, appBuild: appBuild)
        guard !reports.isEmpty else { return true }
        createFolder()
        var ok = true
        var goCrash = readGoCrash()
        for var report in reports {
            let options: JSONSerialization.WritingOptions = [.prettyPrinted, .sortedKeys]
            guard JSONSerialization.isValidJSONObject(report),
                let plain = try? JSONSerialization.data(withJSONObject: report, options: options)
            else { continue }
            // Named without the Go crash, so MetricKit delivering the payload again finds it.
            let id = Self.id(of: plain)
            let url = folder.appending(path: "\(id).json")
            if FileManager.default.fileExists(atPath: url.path) { continue }
            var data = plain
            let attaching = goCrash.map { Self.isGoCrash(report, at: $0.at) } ?? false
            if attaching, let goCrash {
                report["goCrash"] = goCrash.crash.reportValue
                data = (try? JSONSerialization.data(withJSONObject: report, options: options)) ?? plain
            }
            do {
                try data.write(to: url, options: .atomic)
                if attaching {
                    goCrash = nil
                    try? FileManager.default.removeItem(at: folder.appending(path: Self.goCrashName))
                }
            } catch {
                ok = false
            }
        }
        prune()
        forgetGoneOffered()
        return ok
    }

    func keptReports() -> [CrashKeptReport] {
        dropUnreadable()
        return files().compactMap(readReport).sorted { $0.crashedAt > $1.crashedAt }
    }

    /// The newest unoffered report, if keeping is on.
    func card() -> CrashKeptReport? {
        guard keep else { return nil }
        let offered = readOffered()
        return keptReports().first { !offered.contains($0.id) }
    }

    func beginOffering(_ id: String) {
        createFolder()
        try? Data(id.utf8).write(to: folder.appending(path: Self.offeringName), options: .atomic)
    }

    /// Marks every unoffered report offered, so one card covers two crashes.
    func markAllOffered() {
        var offered = readOffered()
        for report in keptReports() { offered.insert(report.id) }
        writeOffered(offered)
        try? FileManager.default.removeItem(at: folder.appending(path: Self.offeringName))
    }

    func shareCopy(of report: CrashKeptReport) throws -> URL {
        let name = Self.shareFileName(crashedAt: report.crashedAt, timeZone: timeZone)
        let directory = FileManager.default.temporaryDirectory.appending(
            path: "Crash Report Share", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let destination = directory.appending(path: name)
        try? FileManager.default.removeItem(at: destination)
        try FileManager.default.copyItem(at: report.file, to: destination)
        return destination
    }

    func deleteAll() {
        try? FileManager.default.removeItem(at: folder)
    }

    static func shareFileName(crashedAt: Date, timeZone: TimeZone) -> String {
        let format = Date.VerbatimFormatStyle(
            format:
                "\(year: .defaultDigits)-\(month: .twoDigits)-\(day: .twoDigits) \(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)).\(minute: .twoDigits)",
            timeZone: timeZone, calendar: Calendar(identifier: .gregorian))
        return "Usual Bot crash report \(crashedAt.formatted(format)).json"
    }

    static func id(of data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: - Go crash

    struct PendingGoCrash: Codable {
        var crash: GoCrash
        /// When the Go output was last written: the crash.
        var at: Date
    }

    /// Reduces the last run's Go output, if it ended in a crash, and deletes it. Off, it only
    /// deletes it. A reduced crash nothing claimed within `keptDays` goes too.
    private func reduceGoOutput() {
        let raw = goOutputURL
        let pendingURL = folder.appending(path: Self.goCrashName)
        defer { try? FileManager.default.removeItem(at: raw) }
        if !keep {
            try? FileManager.default.removeItem(at: pendingURL)
            return
        }
        if let pending = readGoCrash(), clock().timeIntervalSince(pending.at) > Double(Self.keptDays) * 86_400 {
            try? FileManager.default.removeItem(at: pendingURL)
        }
        guard let handle = try? FileHandle(forReadingFrom: raw) else { return }
        defer { try? handle.close() }
        let size = (try? handle.seekToEnd()) ?? 0
        try? handle.seek(toOffset: size > UInt64(Self.goOutputTail) ? size - UInt64(Self.goOutputTail) : 0)
        guard let data = try? handle.readToEnd(),
            let crash = GoCrash.reduce(String(decoding: data, as: UTF8.self))
        else { return }
        let written = (try? raw.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        let pending = PendingGoCrash(crash: crash, at: written ?? clock())
        try? JSONEncoder().encode(pending).write(to: pendingURL, options: .atomic)
    }

    private func readGoCrash() -> PendingGoCrash? {
        guard let data = try? Data(contentsOf: folder.appending(path: Self.goCrashName)) else { return nil }
        return try? JSONDecoder().decode(PendingGoCrash.self, from: data)
    }

    /// Whether a MetricKit crash can be the Go one: an abort (Go raises SIGABRT), in a payload
    /// whose time span holds the Go output's last write, give or take ten minutes. MetricKit's
    /// span isn't documented to be the crash's moment, so a span is all this asks.
    static func isGoCrash(_ report: [String: Any], at: Date) -> Bool {
        let meta = report["diagnosticMetaData"] as? [String: Any]
        if let signal = meta?["signal"] as? Int, signal != 6 { return false }
        let begin = (report["timeStampBegin"] as? String).flatMap { crashDate(["timeStampBegin": $0]) }
        let end = (report["timeStampEnd"] as? String).flatMap { crashDate(["timeStampEnd": $0]) }
        guard let first = begin ?? end, let last = end ?? begin else { return true }
        return first.addingTimeInterval(-600) <= at && at <= last.addingTimeInterval(600)
    }

    // MARK: - Files

    private func createFolder() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    private func files() -> [URL] {
        let urls =
            (try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: [.contentModificationDateKey],
                options: [.skipsHiddenFiles])) ?? []
        return urls.filter { $0.pathExtension == "json" }
    }

    private func dropUnreadable() {
        for url in files() where readReport(url) == nil {
            try? FileManager.default.removeItem(at: url)
        }
    }

    private func readReport(_ url: URL) -> CrashKeptReport? {
        guard let data = try? Data(contentsOf: url),
            let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            object["kind"] as? String == "Usual Bot crash report"
        else { return nil }
        let id = url.deletingPathExtension().lastPathComponent
        let crashed = Self.crashDate(object) ?? clock()
        return CrashKeptReport(id: id, file: url, crashedAt: crashed, contents: data)
    }

    static func crashDate(_ object: [String: Any]) -> Date? {
        let raw = (object["timeStampEnd"] as? String) ?? (object["timeStampBegin"] as? String)
        guard let raw else { return nil }
        let formats = [
            "yyyy-MM-dd HH:mm:ss Z", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ssZ",
            "yyyy-MM-dd'T'HH:mm:ssXXXXX",
        ]
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        for format in formats {
            formatter.dateFormat = format
            if let date = formatter.date(from: raw) { return date }
        }
        return ISO8601DateFormatter().date(from: raw)
    }

    private func prune() {
        let now = clock()
        var reports = files().compactMap(readReport).sorted { $0.crashedAt > $1.crashedAt }
        reports.removeAll { now.timeIntervalSince($0.crashedAt) > Double(Self.keptDays) * 86_400 }
        let kept = Array(reports.prefix(Self.keptCount))
        let keepIDs = Set(kept.map(\.id))
        for report in reports where !keepIDs.contains(report.id) {
            try? FileManager.default.removeItem(at: report.file)
        }
        // Age: anything older than 30 days, even if fewer than 5 remain.
        for report in files().compactMap(readReport)
        where now.timeIntervalSince(report.crashedAt) > Double(Self.keptDays) * 86_400 {
            try? FileManager.default.removeItem(at: report.file)
        }
        forgetGoneOffered()
    }

    private func applyLoopGuard(previous: CrashPreviousRun) {
        let offeringURL = folder.appending(path: Self.offeringName)
        guard previous == .endedBeforeStarting,
            let id = try? String(contentsOf: offeringURL, encoding: .utf8), !id.isEmpty
        else { return }
        var offered = readOffered()
        offered.insert(id.trimmingCharacters(in: .whitespacesAndNewlines))
        writeOffered(offered)
        try? FileManager.default.removeItem(at: offeringURL)
    }

    private func readMarker() -> CrashRunMarker {
        let url = folder.appending(path: Self.markerName)
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return .none }
        let parts = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        let state = parts.first ?? ""
        let build = parts.count > 1 ? parts[1] : ""
        switch state {
        case "running": return .running(build: build)
        case "started": return .started(build: build)
        case "quit": return .quit(build: build)
        default: return .none
        }
    }

    private func writeMarker(_ marker: CrashRunMarker) {
        createFolder()
        let text: String
        switch marker {
        case .none: return
        case .running(let build): text = "running\n\(build)"
        case .started(let build): text = "started\n\(build)"
        case .quit(let build): text = "quit\n\(build)"
        }
        try? Data(text.utf8).write(to: folder.appending(path: Self.markerName), options: .atomic)
    }

    private func readOffered() -> Set<String> {
        let url = folder.appending(path: Self.offeredName)
        guard let data = try? Data(contentsOf: url),
            let list = try? JSONSerialization.jsonObject(with: data) as? [String]
        else { return [] }
        return Set(list)
    }

    private func writeOffered(_ ids: Set<String>) {
        createFolder()
        let data = try? JSONSerialization.data(withJSONObject: ids.sorted(), options: [.sortedKeys])
        try? data?.write(to: folder.appending(path: Self.offeredName), options: .atomic)
    }

    private func forgetGoneOffered() {
        let present = Set(files().map { $0.deletingPathExtension().lastPathComponent })
        let offered = readOffered()
        let kept = offered.intersection(present)
        if kept != offered { writeOffered(kept) }
    }
}

/// One kept crash report, ready to share.
public struct CrashKeptReport: Equatable, Sendable, Identifiable {
    public var id: String
    public var file: URL
    public var crashedAt: Date
    public var contents: Data
}
