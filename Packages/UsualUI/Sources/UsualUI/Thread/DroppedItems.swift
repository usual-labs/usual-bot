import Foundation
import HermesKit
import UniformTypeIdentifiers

#if os(macOS)
    import AppKit
#endif

/// What a drop or a paste added, and why the rest of it wasn't.
struct AttachmentIntake {
    var attachments: [Attachment] = []
    var notice: AttachmentNotice?
}

/// Under the message box: what was dropped or pasted that isn't attached, and why.
struct AttachmentNotice: Equatable {
    let text: String
    /// Copies the app kept of files that would otherwise be gone, for Show in Finder.
    let kept: [URL]
}

/// Files dropped on a chat, taken in while the drop happens (`capture`) and read afterwards
/// (`load`). The read can't wait for the drop to end: a screenshot or screen recording dragged
/// from macOS's floating thumbnail is a file in a folder of screencaptureui's (`TemporaryItems/
/// NSIRD_screencaptureui_…`), which it empties as soon as the drop is accepted, keeping no copy.
/// So each dragged file is cloned into `folder` during the drop. A clone is instant on the same
/// disk; a file on another disk is read where it is, as before, since that's never a staged one.
@MainActor struct DroppedItems {
    enum Source {
        /// Cloned into `folder` during the drop.
        case copy(URL, original: URL)
        /// Read where it is.
        case file(URL)
        /// A promised file on its way into `folder`.
        case promise(PromisedFile)
        /// Image data, as browsers and Photos give it: read through the item provider, as before.
        case provider(NSItemProvider)
        /// Nothing in it could be read.
        case unreadable(name: String?)
    }

    var sources: [Source]
    let folder: URL

    /// Where dropped files are copied, and kept when one that would be gone can't be attached.
    static var folder: URL {
        URL.applicationSupportDirectory.appending(path: "Dropped Files", directoryHint: .isDirectory)
    }

    /// Before the drop's handler returns.
    static func capture(_ providers: [NSItemProvider], into folder: URL = folder) -> DroppedItems {
        #if os(macOS)
            capture(NSPasteboard(name: .drag), providers: providers, into: folder)
        #else
            DroppedItems(sources: providers.map { .provider($0) }, folder: folder)
        #endif
    }

    /// Reads each, the size limit checked first: `limit` is the most any one file may take, `nil`
    /// for no limit (exports to bring over, read here and never sent).
    func load(limit: Int? = Attachment.fileSizeLimit) async -> AttachmentIntake {
        var attachments: [Attachment] = []
        var problems: [Problem] = []
        for source in sources {
            switch await Self.read(source, limit: limit) {
            case .success(let attachment):
                Trace.event("attach.read.item", "ok=1 bytes=\(attachment.data.count)")
                attachments.append(attachment)
            case .failure(let problem):
                Trace.event("attach.read.item", "ok=0 reason=\(problem.traced) kept=\(problem.kept == nil ? 0 : 1)")
                problems.append(problem)
            }
        }
        Trace.event("attach.read", "attached=\(attachments.count) failed=\(problems.count)")
        return AttachmentIntake(attachments: attachments, notice: Problem.notice(problems))
    }

    // MARK: Reading

    struct Problem: Error {
        enum Reason { case unreadable, tooLarge(Int) }
        let name: String?
        let reason: Reason
        var kept: URL?

        var traced: String {
            switch reason {
            case .unreadable: "unreadable"
            case .tooLarge(let limit): "tooLarge limit=\(limit)"
            }
        }

        static func notice(_ problems: [Problem]) -> AttachmentNotice? {
            guard let first = problems.first else { return nil }
            let kept = problems.compactMap(\.kept)
            guard problems.count == 1 else {
                return AttachmentNotice(
                    text: String(
                        localized: "\(problems.count) files aren't attached: they couldn't be read or are too big.")
                        + (kept.isEmpty ? "" : " " + String(localized: "Copies are kept.")),
                    kept: kept)
            }
            let named = first.name.map { "“\($0)”" }
            let text: String =
                switch first.reason {
                case .unreadable:
                    named.map { String(localized: "\($0) couldn't be read, so it isn't attached.") }
                        ?? String(localized: "That item couldn't be read, so it isn't attached.")
                case .tooLarge(let limit):
                    String(
                        localized:
                            "\(named ?? String(localized: "That file")) is over the \(limit / 1024 / 1024) MB limit, so it isn't attached."
                    )
                }
            return AttachmentNotice(
                text: text + (kept.isEmpty ? "" : " " + String(localized: "A copy is kept.")), kept: kept)
        }
    }

    private static func read(_ source: Source, limit: Int?) async -> Result<Attachment, Problem> {
        switch source {
        case .copy(let copy, let original):
            let result = await read(file: copy, limit: limit)
            return settle(copy, original: original, result)
        case .file(let url):
            return await read(file: url, limit: limit)
        case .promise(let promise):
            switch await promise.landed() {
            case .success(let url):
                // Received into a folder of ours: it exists nowhere else, so it's kept if it can't go.
                return settle(url, original: nil, await read(file: url, limit: limit))
            case .failure:
                return .failure(Problem(name: promise.name, reason: .unreadable))
            }
        case .provider(let provider):
            let name = provider.suggestedName
            guard let attachment = await AttachmentLoader.load([provider]).first else {
                return .failure(Problem(name: name, reason: .unreadable))
            }
            return fits(attachment, limit: limit)
        case .unreadable(let name):
            return .failure(Problem(name: name, reason: .unreadable))
        }
    }

    nonisolated static func read(file url: URL, limit: Int?) async -> Result<Attachment, Problem> {
        let name = url.lastPathComponent
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        // Not read at all: a long screen recording can be gigabytes.
        if let limit, size > limit { return .failure(Problem(name: name, reason: .tooLarge(limit))) }
        guard let attachment = await AttachmentLoader.load(url) else {
            return .failure(Problem(name: name, reason: .unreadable))
        }
        return fits(attachment, limit: limit)
    }

    /// Images get less room than other files (`Attachment.sizeLimit`).
    nonisolated private static func fits(_ attachment: Attachment, limit: Int?) -> Result<Attachment, Problem> {
        guard let limit = limit.map({ min($0, attachment.sizeLimit) }) else { return .success(attachment) }
        guard attachment.data.count <= limit else {
            return .failure(Problem(name: attachment.name, reason: .tooLarge(limit)))
        }
        return .success(attachment)
    }

    /// A copy goes once it's attached, and once it couldn't be when its original is still there to
    /// try again. Kept otherwise, so a recording that couldn't go isn't lost.
    private static func settle(
        _ copy: URL, original: URL?, _ result: Result<Attachment, Problem>
    ) -> Result<Attachment, Problem> {
        let holder = copy.deletingLastPathComponent()
        guard case .failure(var problem) = result else {
            try? FileManager.default.removeItem(at: holder)
            return result
        }
        let exists = FileManager.default.fileExists(atPath: copy.path)
        if !exists || original.map(isLasting) == true {
            try? FileManager.default.removeItem(at: holder)
        } else {
            problem.kept = copy
        }
        return .failure(problem)
    }

    /// A file somewhere other than the system's per-user temporary folders, where staged files sit.
    private static func isLasting(_ url: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().path
        guard FileManager.default.fileExists(atPath: path) else { return false }
        return !path.hasPrefix("/private/var/folders/") && !path.hasPrefix("/var/folders/")
            && !path.hasPrefix(FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path)
    }
}

/// A file a drag promised (`NSFilePromiseReceiver`), written into a folder of ours by its source
/// after the drop; `landed` waits for it.
final class PromisedFile: @unchecked Sendable {
    struct TimedOut: Error {}

    let name: String?
    private let lock = NSLock()
    private var result: Result<URL, Error>?
    private var waiting: CheckedContinuation<Result<URL, Error>, Never>?

    init(name: String?) { self.name = name }

    func land(_ result: Result<URL, Error>) {
        lock.lock()
        guard self.result == nil else { return lock.unlock() }
        self.result = result
        let waiting = waiting
        self.waiting = nil
        lock.unlock()
        waiting?.resume(returning: result)
    }

    /// A source that never writes it gives up after `timeout`, so the drop still says so.
    func landed(timeout: Duration = .seconds(60)) async -> Result<URL, Error> {
        let timer = Task { [weak self] in
            try? await Task.sleep(for: timeout)
            self?.land(.failure(TimedOut()))
        }
        defer { timer.cancel() }
        return await withCheckedContinuation { continuation in
            lock.lock()
            if let result {
                lock.unlock()
                continuation.resume(returning: result)
            } else {
                waiting = continuation
                lock.unlock()
            }
        }
    }
}
