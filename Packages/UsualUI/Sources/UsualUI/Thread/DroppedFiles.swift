import Foundation
import HermesKit

/// The folder dropped files are copied into during a drop, and where a copy the notice offers
/// with Show in Finder is kept. A kept copy lives a week: the launch sweep takes anything older,
/// so private screenshots and recordings don't pile up. Left out of backups.
public enum DroppedFiles {
    /// Under the bundle ID, as `Diagnostics` keeps its folder: an unsandboxed Debug build has its
    /// own, apart from an installed app's.
    static var folder: URL {
        URL.applicationSupportDirectory
            .appending(path: Bundle.main.bundleIdentifier ?? "UsualBot", directoryHint: .isDirectory)
            .appending(path: "Dropped Files", directoryHint: .isDirectory)
    }

    /// How long a kept copy stays.
    static let keptFor: TimeInterval = 7 * 24 * 60 * 60

    /// At launch: off the main thread, since the folder could hold anything.
    public static func sweepSoon() {
        let folder = folder
        Task.detached(priority: .utility) { sweep(folder) }
    }

    /// Deletes every entry older than `keptFor`, and every empty folder.
    nonisolated static func sweep(_ folder: URL, now: Date = .now) {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .isDirectoryKey]
        guard
            let entries = try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: Array(keys))
        else { return }
        var removed = 0
        for entry in entries {
            let values = try? entry.resourceValues(forKeys: keys)
            let age = values?.contentModificationDate.map { now.timeIntervalSince($0) } ?? .infinity
            // A minute's grace: a promised file may be on its way into a fresh, empty one.
            let empty =
                age > 60 && values?.isDirectory == true
                && (try? FileManager.default.contentsOfDirectory(atPath: entry.path))?.isEmpty == true
            let old = age > keptFor
            if old || empty, (try? FileManager.default.removeItem(at: entry)) != nil { removed += 1 }
        }
        Trace.event("attach.sweep", "entries=\(entries.count) removed=\(removed)")
    }

    /// Made if it isn't there, and marked so Time Machine and iCloud backups skip it.
    nonisolated static func prepare(_ folder: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var url = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }

    /// A folder of its own in `folder`, so a file keeps its own name.
    nonisolated static func holder(in folder: URL) throws -> URL {
        try prepare(folder)
        let holder = folder.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: holder, withIntermediateDirectories: true)
        return holder
    }

    /// Writes a read attachment back out as a kept copy, for one that can't go where it was dropped.
    nonisolated static func keep(_ attachment: Attachment, in folder: URL) -> URL? {
        guard let holder = try? holder(in: folder) else { return nil }
        let url = holder.appending(path: attachment.name)
        guard (try? attachment.data.write(to: url)) != nil else {
            try? FileManager.default.removeItem(at: holder)
            return nil
        }
        return url
    }

    /// In the system's per-user temporary folders or a `TemporaryItems` folder, where apps stage
    /// files they take away again; or gone already.
    nonisolated static func isTemporary(_ url: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().path
        guard FileManager.default.fileExists(atPath: path) else { return true }
        let temporary = FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path
        return path.hasPrefix("/private/var/folders/") || path.hasPrefix("/var/folders/")
            || path.hasPrefix(temporary) || path.contains("/TemporaryItems/") || path.contains("/.TemporaryItems/")
    }
}
