import Foundation

/// What a crash report may keep from Apple's MetricKit payload. An allowlist, as
/// `docs/agents/decisions.md` "Reporting a problem": only listed fields go in; anything Apple
/// adds later stays out, even when it might have been harmless. One field comes from elsewhere:
/// `goCrash`, the Go runtime's reason (`GoCrash`), which `CrashReportStore` adds.
enum CrashReportRedaction {
    /// Metadata kept from `diagnosticMetaData`. `regionFormat` (where the person is), `pid`,
    /// `lowPowerModeEnabled` and free text (`terminationReason` is scrubbed apart) stay out.
    static let keptMeta: Set<String> = [
        "appVersion", "appBuildVersion", "osVersion", "deviceType", "platformArchitecture",
        "bundleIdentifier", "isTestFlightApp", "exceptionType", "exceptionCode", "signal",
    ]
    /// From `exceptionReason`: names and types only. `composedMessage`, `formatString` and
    /// `arguments` can quote a chat line, a host or a token.
    static let keptReason: Set<String> = ["exceptionName", "exceptionType", "className"]
    /// Call-stack frames: binary, UUID, address, offset, sample count, children.
    static let keptFrame: Set<String> = [
        "binaryName", "binaryUUID", "address", "offsetIntoBinaryTextSegment", "sampleCount",
        "subFrames",
    ]
    static let keptStack: Set<String> = ["threadAttributed", "callStackRootFrames"]
    static let keptTree: Set<String> = ["callStacks", "callStackPerThread"]

    /// One redacted crash, with the report's own header. `nil` when the payload holds no crash.
    static func reports(
        from json: Data, previousRun: String, appVersion: String, appBuild: String
    ) -> [[String: Any]] {
        guard let object = try? JSONSerialization.jsonObject(with: json) as? [String: Any],
            let crashes = object["crashDiagnostics"] as? [[String: Any]], !crashes.isEmpty
        else { return [] }
        return crashes.map { crash in
            var report: [String: Any] = [
                "kind": "Usual Bot crash report",
                "appVersion": appVersion,
                "appBuildVersion": appBuild,
                "previousRun": previousRun,
            ]
            if let begin = object["timeStampBegin"] { report["timeStampBegin"] = begin }
            if let end = object["timeStampEnd"] { report["timeStampEnd"] = end }
            if let tree = crash["callStackTree"] as? [String: Any] {
                report["callStackTree"] = allow(tree, keys: keptTree, nested: keepTreeValue)
            }
            if let meta = crash["diagnosticMetaData"] as? [String: Any] {
                report["diagnosticMetaData"] = keepMeta(meta)
            }
            return report
        }
    }

    static func keepMeta(_ meta: [String: Any]) -> [String: Any] {
        var kept: [String: Any] = [:]
        for key in keptMeta {
            if let value = meta[key] { kept[key] = value }
        }
        if let reason = meta["exceptionReason"] as? [String: Any] {
            kept["exceptionReason"] = allow(reason, keys: keptReason, nested: { $1 })
        }
        if let reason = meta["terminationReason"] as? String {
            kept["terminationReason"] = scrub(reason)
        }
        return kept
    }

    static func keepTreeValue(_ key: String, _ value: Any) -> Any {
        if key == "callStacks", let stacks = value as? [[String: Any]] {
            return stacks.map { stack -> [String: Any] in
                allow(stack, keys: keptStack, nested: keepStackValue)
            }
        }
        return value
    }

    static func keepStackValue(_ key: String, _ value: Any) -> Any {
        if key == "callStackRootFrames", let frames = value as? [[String: Any]] {
            return frames.map(keepFrame)
        }
        return value
    }

    static func keepFrame(_ frame: [String: Any]) -> [String: Any] {
        var kept: [String: Any] = [:]
        for key in keptFrame {
            guard let value = frame[key] else { continue }
            if key == "subFrames", let children = value as? [[String: Any]] {
                kept[key] = children.map(keepFrame)
            } else if key != "subFrames" {
                kept[key] = value
            }
        }
        return kept
    }

    static func allow(
        _ dictionary: [String: Any], keys: Set<String>, nested: (String, Any) -> Any
    ) -> [String: Any] {
        var kept: [String: Any] = [:]
        for key in keys {
            if let value = dictionary[key] { kept[key] = nested(key, value) }
        }
        return kept
    }

    /// File paths, email addresses, IP addresses, host names, and a string longer than 200
    /// characters, become `[removed]`.
    static func scrub(_ text: String) -> String {
        if text.count > 200 { return "[removed]" }
        var result = text
        for pattern in patterns {
            result = pattern.stringByReplacingMatches(
                in: result, range: NSRange(result.startIndex..., in: result), withTemplate: "[removed]")
        }
        return result
    }

    private static let patterns: [NSRegularExpression] = {
        let sources = [
            #"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#,
            #"\b(?:\d{1,3}\.){3}\d{1,3}\b"#,
            #"\b(?:[A-Fa-f0-9]{1,4}:){2,7}[A-Fa-f0-9]{1,4}\b"#,
            #"(?:/|\\\\)[^\s]+"#,
            #"\b(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}\b"#,
        ]
        return sources.compactMap { try? NSRegularExpression(pattern: $0) }
    }()
}
