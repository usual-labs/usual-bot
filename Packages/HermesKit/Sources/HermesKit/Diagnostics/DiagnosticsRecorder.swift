import CryptoKit
import Foundation
import os

/// Writes `Trace` lines to a file on the device while Settings › Diagnostics records: one JSON
/// line each (`DiagnosticsLine`), one file per launch, in Application Support's `Diagnostics`.
///
/// `record` only appends to a buffer under a lock; a utility queue turns the buffer into lines and
/// appends them every few seconds, when the app goes inactive and when it quits, each flush one
/// write of whole lines. A crash loses what was buffered, and at worst cuts the last line short,
/// which the reader skips. Off, there's no buffer, no file and no timer.
///
/// A write that fails (the disk full, the file taken away) closes that file, and its lines and
/// those until a new one opens are counted as lost; the file is deleted only when it held nothing
/// but its header. A new file is tried at a flush a minute later, no sooner, so a full disk costs
/// one try a minute and never a loop.
final class DiagnosticsRecorder: @unchecked Sendable {
    // @unchecked: `pending` is behind its lock; everything else is touched only on `queue`.

    struct Limits: Sendable {
        var days = 7
        var bytes: Int64 = 200 * 1_000_000
        /// A file this big ends, and the launch goes on in another.
        var fileBytes: Int64 = 50 * 1_000_000
        /// The most lines waiting between flushes; past it the oldest go, counted.
        var buffered = 20_000
    }

    struct Entry {
        let at: Date
        let sinceLaunch: Int
        let text: String
    }

    let folder: URL
    let limits: Limits
    /// Once per file: the build, device, system and settings the lines ran under.
    let header: @Sendable () -> [String: String]
    private let flushEvery: DispatchTimeInterval
    /// Where this device's key for `Trace.tag`s is kept (`DiagnosticsLine.salted`): beside the
    /// folder, so an export of the folder never holds it.
    let saltFile: URL
    /// Appends to the file, and opens one; tests give ones that fail.
    private let writer: @Sendable (FileHandle, Data) throws -> Void
    private let opener: @Sendable (URL) throws -> FileHandle
    private let clock: @Sendable () -> Date
    static let retryAfter: TimeInterval = 60

    private let pending = OSAllocatedUnfairLock<(entries: [Entry], lost: Int)?>(initialState: nil)
    private let queue = DispatchQueue(label: "UsualBot.diagnostics", qos: .utility)
    private var handle: FileHandle?
    private(set) var fileURL: URL?
    private var written: Int64 = 0
    private var timer: DispatchSourceTimer?
    private var flushes = 0
    /// Files this launch has started.
    private var parts = 0
    private(set) var session = ""
    private var salt: SymmetricKey?
    /// After a failed write: when a new file may be tried, and the lines lost meanwhile.
    private var retryAt: Date?
    private var lostWhileFailing = 0
    /// The bytes of the file's header: a file no longer than this holds no recording.
    private var headerBytes: Int64 = 0
    /// Files tried, for tests.
    private var opens = 0

    init(
        folder: URL, limits: Limits = Limits(), flushEvery: DispatchTimeInterval = .seconds(5),
        saltFile: URL? = nil,
        writer: @escaping @Sendable (FileHandle, Data) throws -> Void = { try $0.write(contentsOf: $1) },
        opener: @escaping @Sendable (URL) throws -> FileHandle = { try FileHandle(forWritingTo: $0) },
        clock: @escaping @Sendable () -> Date = { .now },
        header: @escaping @Sendable () -> [String: String] = { [:] }
    ) {
        self.folder = folder
        self.limits = limits
        self.flushEvery = flushEvery
        self.saltFile = saltFile ?? folder.deletingLastPathComponent().appending(path: "DiagnosticsKey")
        self.writer = writer
        self.opener = opener
        self.clock = clock
        self.header = header
    }

    /// Files tried since this recorder was made.
    var fileOpens: Int { queue.sync { opens } }

    var isOn: Bool { pending.withLock { $0 != nil } }

    /// Keeps `text` for the next flush, while on.
    func record(_ text: String, at date: Date, sinceLaunch: Int) {
        pending.withLock { state in
            guard state != nil else { return }
            state!.entries.append(Entry(at: date, sinceLaunch: sinceLaunch, text: text))
            if state!.entries.count > limits.buffered {
                state!.entries.removeFirst()
                state!.lost += 1
            }
        }
    }

    func start() {
        let started = pending.withLock { state -> Bool in
            guard state == nil else { return false }
            state = ([], 0)
            return true
        }
        guard started else { return }
        queue.async { [self] in
            session = Self.newSession()
            parts = 0
            salt = Self.salt(at: saltFile)
            retryAt = nil
            lostWhileFailing = 0
            openFile()
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now() + flushEvery, repeating: flushEvery, leeway: .seconds(2))
            timer.setEventHandler { [weak self] in self?.flushNow() }
            timer.resume()
            self.timer = timer
        }
    }

    /// Writes what's buffered and closes the file: nothing more is kept or written.
    func stop() {
        let rest = pending.withLock { state -> (entries: [Entry], lost: Int)? in
            defer { state = nil }
            return state
        }
        guard let rest else { return }
        queue.async { [self] in
            write(rest)
            timer?.cancel()
            timer = nil
            try? handle?.close()
            handle = nil
            fileURL = nil
        }
    }

    /// Writes what's buffered; `wait` holds the caller until it's on disk (quitting, exporting).
    func flush(wait: Bool = false) {
        if wait { queue.sync { flushNow() } } else { queue.async { [self] in flushNow() } }
    }

    private func flushNow() {
        let taken = pending.withLock { state -> (entries: [Entry], lost: Int)? in
            guard let current = state else { return nil }
            state = ([], 0)
            return current
        }
        guard let taken else { return }
        write(taken)
        flushes += 1
        // About once a minute: a file gone over its size, and the folder's age and size.
        if flushes.isMultiple(of: 12) { prune() }
    }

    private func write(_ batch: (entries: [Entry], lost: Int)) {
        guard !batch.entries.isEmpty || batch.lost > 0 else { return }
        if handle == nil, let retryAt, clock() >= retryAt {
            self.retryAt = nil
            openFile()
        }
        guard handle != nil else {
            if retryAt != nil { lostWhileFailing += batch.entries.count + batch.lost }
            return
        }
        var text = ""
        let lost = batch.lost + lostWhileFailing
        if lost > 0, let first = batch.entries.first {
            text +=
                DiagnosticsLine.json(
                    "diag.lost lines=\(lost)", at: first.at, sinceLaunch: first.sinceLaunch, session: session)!
                + "\n"
        }
        for entry in batch.entries {
            guard
                let line = DiagnosticsLine.json(
                    entry.text, at: entry.at, sinceLaunch: entry.sinceLaunch, session: session,
                    tags: salt.map { .salted($0) } ?? .leftOut)
            else { continue }
            text += line + "\n"
        }
        guard append(Data(text.utf8)) else {
            lostWhileFailing = lost + batch.entries.count
            return
        }
        lostWhileFailing = 0
        if written >= limits.fileBytes {
            // Let go of the full part before the next opens: if that fails, nothing writes to a
            // closed handle, and the full part stays.
            try? handle?.close()
            handle = nil
            fileURL = nil
            openFile()
        }
    }

    /// `false` when the write failed, and the file was dropped.
    @discardableResult private func append(_ data: Data) -> Bool {
        guard let handle else { return false }
        guard !data.isEmpty else { return true }
        do {
            try writer(handle, data)
            written += Int64(data.count)
            return true
        } catch {
            failed()
            return false
        }
    }

    /// The disk is full, or the file went: close it, and try a new one a minute from now. Deleted
    /// only when it held nothing but its header: what's recorded stays.
    private func failed() {
        try? handle?.close()
        handle = nil
        if let fileURL, written <= headerBytes { try? FileManager.default.removeItem(at: fileURL) }
        fileURL = nil
        retryAt = clock().addingTimeInterval(Self.retryAfter)
    }

    private func openFile() {
        opens += 1
        let manager = FileManager.default
        try? manager.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var folder = self.folder
        try? folder.setResourceValues(values)
        // A launch's later files say which part they are: two can start in the same second.
        parts += 1
        let name = "\(Self.fileStamp(.now))-\(session)" + (parts > 1 ? "-\(parts)" : "") + ".jsonl"
        let url = folder.appending(path: name)
        guard !manager.fileExists(atPath: url.path(percentEncoded: false)),
            manager.createFile(atPath: url.path(percentEncoded: false), contents: nil)
        else {
            retryAt = clock().addingTimeInterval(Self.retryAfter)
            return
        }
        guard let handle = try? opener(url) else {
            try? manager.removeItem(at: url)  // the empty file just made
            retryAt = clock().addingTimeInterval(Self.retryAfter)
            return
        }
        self.handle = handle
        fileURL = url
        written = 0
        headerBytes = 0
        var fields = header()
        fields["t"] = DiagnosticsLine.timestamp(.now)
        fields["s"] = session
        fields["e"] = "session.start"
        fields["up"] = String(Trace.milliseconds(since: Trace.launched))
        if let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]) {
            guard append(data + Data("\n".utf8)) else { return }
            headerBytes = written
        }
        prune()
    }

    /// Takes away files older than `limits.days`, then the oldest until the folder fits
    /// `limits.bytes`. The file being written stays.
    func prune(now: Date = .now) {
        let files = Self.files(in: folder)
        let oldest = now.addingTimeInterval(-Double(limits.days) * 86_400)
        var kept: [(url: URL, date: Date, bytes: Int64)] = []
        for file in files where file.url != fileURL {
            if file.date < oldest {
                try? FileManager.default.removeItem(at: file.url)
            } else {
                kept.append(file)
            }
        }
        var total = kept.reduce(Int64(0)) { $0 + $1.bytes } + written
        for file in kept.sorted(by: { $0.date < $1.date }) where total > limits.bytes {
            try? FileManager.default.removeItem(at: file.url)
            total -= file.bytes
        }
    }

    /// The files in `folder`, with when each last changed and its size.
    static func files(in folder: URL) -> [(url: URL, date: Date, bytes: Int64)] {
        let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey]
        let urls =
            (try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles])) ?? []
        return urls.compactMap { url in
            guard let values = try? url.resourceValues(forKeys: Set(keys)), values.isRegularFile == true else {
                return nil
            }
            return (url, values.contentModificationDate ?? .distantPast, Int64(values.fileSize ?? 0))
        }
    }

    struct Usage: Equatable, Sendable {
        var bytes: Int64
        /// When the oldest file kept was last written, `nil` with none.
        var oldest: Date?
    }

    func usage() -> Usage {
        queue.sync {
            let files = Self.files(in: folder)
            return Usage(bytes: files.reduce(0) { $0 + $1.bytes }, oldest: files.map(\.date).min())
        }
    }

    /// Removes every file; while recording, a new one starts.
    func deleteAll() {
        pending.withLock { state in
            if state != nil { state = ([], 0) }
        }
        queue.sync {
            try? handle?.close()
            handle = nil
            fileURL = nil
            for file in Self.files(in: folder) { try? FileManager.default.removeItem(at: file.url) }
            if isOn { openFile() }
        }
    }

    /// Runs `work` with every file on disk and nothing being written: exporting.
    func withFilesWritten<T>(_ work: (URL) throws -> T) rethrows -> T {
        flush(wait: true)
        return try queue.sync { try work(folder) }
    }

    /// This device's key for tags: made once, kept beside the folder, never in an export or a
    /// backup. `nil` when it can't be kept, and then tags are left out (`DiagnosticsLine`).
    static func salt(at url: URL) -> SymmetricKey? {
        if let data = try? Data(contentsOf: url), data.count == 32 { return SymmetricKey(data: data) }
        let key = SymmetricKey(size: .bits256)
        let data = key.withUnsafeBytes { Data($0) }
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        do {
            try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            return nil
        }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var url = url
        try? url.setResourceValues(values)
        return key
    }

    /// Eight hex digits, for lines from one launch.
    private static func newSession() -> String {
        String(format: "%08x", UInt32.random(in: .min ... .max))
    }

    static func fileStamp(_ date: Date) -> String {
        let format = Date.VerbatimFormatStyle(
            format:
                "\(year: .defaultDigits)\(month: .twoDigits)\(day: .twoDigits)-\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))\(minute: .twoDigits)\(second: .twoDigits)",
            timeZone: .current, calendar: Calendar(identifier: .gregorian))
        return date.formatted(format)
    }
}
