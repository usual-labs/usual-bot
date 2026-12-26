import Foundation

/// One recording session's health, kept in memory and written as `session.summary`. Numbers only.
/// Counts stay in fixed histograms, so a long session does not grow arrays that are sorted each minute.
struct SessionHealth: Equatable, Sendable {
    var foreground: TimeInterval = 0
    var stalls = Histogram(buckets: 512, width: 10)
    var hangs = 0
    var built = Histogram(buckets: 256, width: 4)
    var memory = Histogram(buckets: 256, width: 8)
    var chats = 0
    var replies = 0
    var build = ""

    mutating func addForeground(_ seconds: TimeInterval) {
        if seconds > 0 { foreground += seconds }
    }

    mutating func stall(_ ms: Int) { stalls.add(ms) }
    mutating func hang() { hangs += 1 }
    mutating func noteBuilt(_ rows: Int) { built.add(rows) }
    mutating func noteMemory(_ mb: Double) { memory.add(Int(mb.rounded())) }
    mutating func chat() { chats += 1 }
    mutating func reply() { replies += 1 }

    /// `fg_min=… stalls=… stall_per_min=… stall_p50=… stall_p95=… stall_worst=… hangs=…
    /// built_p50=… built_max=… mem_p50=… mem_max=… chats=… replies=… build=…`
    func fields() -> String {
        let minutes = foreground / 60
        let perMin = minutes > 0 ? Double(stalls.count) / minutes : 0
        return Trace.fields(
            "fg_min=\(Self.oneDecimal(minutes))",
            "stalls=\(stalls.count)",
            "stall_per_min=\(Self.oneDecimal(perMin))",
            "stall_p50=\(stalls.percentile(0.50))",
            "stall_p95=\(stalls.percentile(0.95))",
            "stall_worst=\(stalls.worst)",
            "hangs=\(hangs)",
            "built_p50=\(built.percentile(0.50))",
            "built_max=\(built.worst)",
            "mem_p50=\(Self.oneDecimal(Double(memory.percentile(0.50))))",
            "mem_max=\(Self.oneDecimal(Double(memory.worst)))",
            "chats=\(chats)",
            "replies=\(replies)",
            build.isEmpty ? "" : "build=\(build)")
    }

    static func oneDecimal(_ value: Double) -> String {
        String(format: "%.1f", value)
    }

    /// Fixed buckets. The last bucket holds everything past the range; `worst` is exact.
    struct Histogram: Equatable, Sendable {
        var counts: [Int]
        let width: Int
        var count = 0
        var worst = 0

        init(buckets: Int, width: Int) {
            counts = Array(repeating: 0, count: buckets)
            self.width = width
        }

        mutating func add(_ value: Int) {
            let value = max(0, value)
            count += 1
            worst = max(worst, value)
            let index = min(counts.count - 1, value / width)
            counts[index] += 1
        }

        /// Nearest-rank, reported as the bucket's lower edge, or `worst` in the last bucket.
        func percentile(_ p: Double) -> Int {
            guard count > 0 else { return 0 }
            let rank = min(count - 1, max(0, Int((Double(count) * p).rounded(.up)) - 1))
            var seen = 0
            for (index, n) in counts.enumerated() {
                seen += n
                if seen > rank {
                    return index == counts.count - 1 ? worst : index * width
                }
            }
            return worst
        }
    }

    static func liveURL(beside folder: URL) -> URL {
        folder.deletingLastPathComponent().appending(path: "DiagnosticsSummary")
    }

    static func writeLive(_ fields: String, session: String, beside folder: URL) {
        let text = "s=\(session)\n\(fields)\n"
        let url = liveURL(beside: folder)
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: url, options: .atomic)
    }

    static func removeLive(beside folder: URL) {
        try? FileManager.default.removeItem(at: liveURL(beside: folder))
    }

    /// One row per session: each `session.summary` in the jsonl, then the live file if that
    /// session has not been written to the jsonl yet.
    static func summaries(in folder: URL, live: URL) -> Data {
        var bySession: [String: [String: Any]] = [:]
        var order: [String] = []
        for file in DiagnosticsRecorder.files(in: folder) where file.url.pathExtension == "jsonl" {
            guard let text = try? String(contentsOf: file.url, encoding: .utf8) else { continue }
            for line in text.split(separator: "\n") {
                guard let object = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                    object["e"] as? String == "session.summary"
                else { continue }
                let session = object["s"] as? String ?? "?"
                if bySession[session] == nil { order.append(session) }
                bySession[session] = object
            }
        }
        if let text = try? String(contentsOf: live, encoding: .utf8) {
            let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
            let session = lines.first?.hasPrefix("s=") == true ? String(lines[0].dropFirst(2)) : "?"
            if bySession[session] == nil, lines.count > 1,
                let json = DiagnosticsLine.json(
                    "session.summary \(lines[1])", at: .now, sinceLaunch: 0, session: session),
                let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
            {
                order.append(session)
                bySession[session] = object
            }
        }
        let rows = order.compactMap { bySession[$0] }
        return (try? JSONSerialization.data(withJSONObject: rows, options: [.sortedKeys])) ?? Data("[]".utf8)
    }
}
