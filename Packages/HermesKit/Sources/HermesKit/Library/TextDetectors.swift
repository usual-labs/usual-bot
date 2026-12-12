import Foundation

/// The app's data detectors, one of each for every message: making one compiles its patterns,
/// far slower than a match. Matching only reads them, from any thread.
public enum TextDetectors {
    /// Web and mail addresses. On its own, because it runs on every word of a reply as it comes in.
    public nonisolated(unsafe) static let links = try? NSDataDetector(
        types: NSTextCheckingResult.CheckingType.link.rawValue)

    /// Dates and times, street addresses and phone numbers: what a finished message's words can
    /// act on (`DetectedItem` in UsualUI).
    public nonisolated(unsafe) static let actionable = try? NSDataDetector(
        types: NSTextCheckingResult.CheckingType.date.rawValue | NSTextCheckingResult.CheckingType.address.rawValue
            | NSTextCheckingResult.CheckingType.phoneNumber.rawValue)
}
