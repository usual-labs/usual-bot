import Foundation

/// The last known state of a recording run, written as the phase changes and at each heartbeat,
/// so the next launch can say how the previous one ended. A small file beside the diagnostics
/// folder, never inside it: an export must not carry it, and prune must not take it.
enum PreviousRun {
    struct Record: Equatable, Sendable {
        var phase = "none"
        var heartbeat = Date.distantPast
        var memoryWarning = false
        var terminate = false
        var build = ""
        var os = ""
        var boot: TimeInterval = 0
        var memMb = 0.0
    }

    static func url(beside folder: URL) -> URL {
        folder.deletingLastPathComponent().appending(path: "DiagnosticsRun")
    }

    static func read(beside folder: URL) -> Record? {
        guard let text = try? String(contentsOf: url(beside: folder), encoding: .utf8) else { return nil }
        var record = Record()
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: "=", maxSplits: 1).map(String.init)
            guard parts.count == 2 else { continue }
            switch parts[0] {
            case "phase": record.phase = parts[1]
            case "heartbeat": record.heartbeat = Date(timeIntervalSince1970: Double(parts[1]) ?? 0)
            case "memory_warning": record.memoryWarning = parts[1] == "1"
            case "terminate": record.terminate = parts[1] == "1"
            case "build": record.build = parts[1]
            case "os": record.os = parts[1]
            case "boot": record.boot = Double(parts[1]) ?? 0
            case "mem_mb": record.memMb = Double(parts[1]) ?? 0
            default: break
            }
        }
        return record.phase == "none" && record.build.isEmpty ? nil : record
    }

    static func write(_ record: Record, beside folder: URL) {
        let text = [
            "phase=\(record.phase)",
            "heartbeat=\(record.heartbeat.timeIntervalSince1970)",
            "memory_warning=\(record.memoryWarning ? 1 : 0)",
            "terminate=\(record.terminate ? 1 : 0)",
            "build=\(record.build)",
            "os=\(record.os)",
            "boot=\(record.boot)",
            "mem_mb=\(record.memMb)",
        ].joined(separator: "\n")
        let url = url(beside: folder)
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: url, options: .atomic)
    }

    static func remove(beside folder: URL) {
        try? FileManager.default.removeItem(at: url(beside: folder))
    }

    /// `major.minor`, two numbers DiagnosticsLine keeps as a decimal.
    static var os: String {
        let version = ProcessInfo.processInfo.operatingSystemVersion
        return "\(version.majorVersion).\(version.minorVersion)"
    }

    /// Seconds since the epoch of this boot: a later launch whose boot differs has rebooted.
    static var boot: TimeInterval {
        Date.now.timeIntervalSince1970 - ProcessInfo.processInfo.systemUptime
    }

    /// Digits and letters only: a test bundle with no version still writes a field the file keeps.
    static func plain(_ text: String) -> String {
        let kept = text.filter { $0.isASCII && ($0.isLetter || $0.isNumber) }
        return kept.isEmpty ? "0" : String(kept.prefix(40))
    }

    static func crashWord(_ previous: CrashPreviousRun) -> String {
        switch previous {
        case .quitNormally: "quit"
        case .endedUncleanly: "unclean"
        case .endedBeforeStarting: "starting"
        case .unknown: "unknown"
        }
    }
}
