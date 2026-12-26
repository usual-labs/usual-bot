import Foundation

/// One recording session's health, kept in memory and written as `session.summary`. Numbers only.
struct SessionHealth: Equatable, Sendable {
    var foreground: TimeInterval = 0
    var stalls: [Int] = []
    var hangs = 0
    var built: [Int] = []
    var memory: [Double] = []
    var chats = 0
    var replies = 0
    var build = ""

    mutating func addForeground(_ seconds: TimeInterval) {
        if seconds > 0 { foreground += seconds }
    }

    mutating func stall(_ ms: Int) { stalls.append(ms) }
    mutating func hang() { hangs += 1 }
    mutating func noteBuilt(_ rows: Int) { built.append(rows) }
    mutating func noteMemory(_ mb: Double) { memory.append(mb) }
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
            "stall_p50=\(Self.percentile(stalls, 0.50))",
            "stall_p95=\(Self.percentile(stalls, 0.95))",
            "stall_worst=\(stalls.max() ?? 0)",
            "hangs=\(hangs)",
            "built_p50=\(Self.percentile(built, 0.50))",
            "built_max=\(built.max() ?? 0)",
            "mem_p50=\(Self.oneDecimal(Self.percentile(memory, 0.50)))",
            "mem_max=\(Self.oneDecimal(memory.max() ?? 0))",
            "chats=\(chats)",
            "replies=\(replies)",
            build.isEmpty ? "" : "build=\(build)")
    }

    /// Nearest-rank, 0 when empty.
    static func percentile(_ values: [Int], _ p: Double) -> Int {
        guard !values.isEmpty else { return 0 }
        let sorted = values.sorted()
        let rank = min(sorted.count - 1, max(0, Int((Double(sorted.count) * p).rounded(.up)) - 1))
        return sorted[rank]
    }

    static func percentile(_ values: [Double], _ p: Double) -> Double {
        guard !values.isEmpty else { return 0 }
        let sorted = values.sorted()
        let rank = min(sorted.count - 1, max(0, Int((Double(sorted.count) * p).rounded(.up)) - 1))
        return sorted[rank]
    }

    static func oneDecimal(_ value: Double) -> String {
        String(format: "%.1f", value)
    }

    /// Every `session.summary` in `folder`'s jsonl files, as a JSON array.
    static func summaries(in folder: URL) -> Data {
        var rows: [[String: Any]] = []
        for file in DiagnosticsRecorder.files(in: folder) where file.url.pathExtension == "jsonl" {
            guard let text = try? String(contentsOf: file.url, encoding: .utf8) else { continue }
            for line in text.split(separator: "\n") {
                guard let object = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                    object["e"] as? String == "session.summary"
                else { continue }
                rows.append(object)
            }
        }
        return (try? JSONSerialization.data(withJSONObject: rows, options: [.sortedKeys])) ?? Data("[]".utf8)
    }
}
