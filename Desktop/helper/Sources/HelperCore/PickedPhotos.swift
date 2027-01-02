import Foundation

/// A line from the photo picker to the app: how many were picked, and then the files they became.
public struct PhotosLine: Codable, Equatable, Sendable {
    public struct File: Codable, Equatable, Sendable {
        /// In the folder the app gave.
        public let file: String
        /// What Photos calls it, with the file's own extension.
        public let name: String

        public init(_ index: Int, suggested: String?, pathExtension: String) {
            let end = pathExtension.isEmpty ? "" : "." + pathExtension.lowercased()
            file = "\(index)\(end)"
            let given = (suggested ?? "").replacingOccurrences(of: "/", with: "-").trimmingCharacters(in: .whitespaces)
            let base = given.isEmpty ? "Photo \(index + 1)" : given
            name = base.lowercased().hasSuffix(end) ? base : base + end
        }
    }

    /// Some are still to come from iCloud.
    public var coming: Int?
    /// In the order they were picked.
    public var files: [File]?
    /// Ones Photos couldn't give.
    public var failed: Int?

    public init(coming: Int? = nil, files: [File]? = nil, failed: Int? = nil) {
        self.coming = coming
        self.files = files
        self.failed = failed
    }

    public var line: String {
        guard let data = try? JSONEncoder().encode(self) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}
