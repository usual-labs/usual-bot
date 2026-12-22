import Foundation
import MetricKit

/// Apple's own reports on the app (MetricKit), each written as it arrives beside the diagnostics
/// lines, while they record. The system sends metrics at most once a day, and diagnostics (a
/// crash, a hang, too much CPU or disk) at the next launch; a report that arrives while recording
/// is off isn't kept.
///
/// `MXMetricManager` is marked to be deprecated in the 27 SDKs in favour of `MetricManager`, which
/// is 27 only; this app still runs on 26, so it keeps the older one, which both deliver.
final class MetricReports: NSObject, MXMetricManagerSubscriber, @unchecked Sendable {
    // @unchecked: `folder` never changes; `subscribed` is only touched on the main thread.
    private let folder: URL
    private let written: @Sendable (String) -> Void
    private var subscribed = false

    /// `written` hears each file's kind (`metrics`, `diagnostics`) for the lines.
    init(folder: URL, written: @escaping @Sendable (String) -> Void) {
        self.folder = folder
        self.written = written
    }

    @MainActor func start() {
        guard !subscribed else { return }
        subscribed = true
        MXMetricManager.shared.add(self)
    }

    @MainActor func stop() {
        guard subscribed else { return }
        subscribed = false
        MXMetricManager.shared.remove(self)
    }

    func didReceive(_ payloads: [MXMetricPayload]) {
        for payload in payloads { save(payload.jsonRepresentation(), kind: "metrics") }
    }

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for payload in payloads { save(payload.jsonRepresentation(), kind: "diagnostics") }
    }

    private func save(_ json: Data, kind: String) {
        guard let scrubbed = Self.scrub(json) else { return }
        let url = folder.appending(
            path: "metrickit-\(DiagnosticsRecorder.fileStamp(.now))-\(kind)-\(UUID().uuidString.prefix(8)).json")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        guard (try? scrubbed.write(to: url, options: .atomic)) != nil else { return }
        written(kind)
    }

    /// Keys that can carry words: an Objective-C exception's message and its arguments, and the
    /// memory region a crash was in, which can name a file's path. Everything else is numbers,
    /// Apple's codes and the app's own binaries.
    static let leftOut: Set<String> = ["composedMessage", "arguments", "virtualMemoryRegionInfo"]

    static func scrub(_ json: Data) -> Data? {
        guard let object = try? JSONSerialization.jsonObject(with: json) else { return nil }
        func clean(_ value: Any) -> Any {
            if let dictionary = value as? [String: Any] {
                return dictionary.filter { !leftOut.contains($0.key) }.mapValues(clean)
            }
            if let array = value as? [Any] { return array.map(clean) }
            return value
        }
        return try? JSONSerialization.data(withJSONObject: clean(object), options: [.prettyPrinted, .sortedKeys])
    }
}
