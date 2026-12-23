import Foundation
import HermesKit
import UniformTypeIdentifiers

#if os(macOS)
    import AppKit
#endif

/// What a drop or a paste added, and why the rest of it wasn't.
struct AttachmentIntake: Sendable {
    var attachments: [Attachment] = []
    var notice: AttachmentNotice?
    /// Where attachments read in place came from, while that's a lasting place: if one can't go
    /// after all, Show in Finder points there and no copy is made.
    var originals: [Attachment.ID: URL] = [:]
}

/// A drop's notice whose chat pane has gone by the time its read ends (a room picked, the window
/// closed): the next chat or room on screen shows it. Its copies are kept meanwhile.
@MainActor @Observable final class DropNotices {
    static let shared = DropNotices()
    var waiting: AttachmentNotice?
}

/// Files dropped on a chat, taken in while the drop happens (`capture`) and read afterwards
/// (`load`). The read can't wait for the drop to end: a screenshot or screen recording dragged
/// from macOS's floating thumbnail is a file in a folder of screencaptureui's (`TemporaryItems/
/// NSIRD_screencaptureui_…`), which it empties as soon as the drop is accepted, keeping no copy.
/// So a dragged file that could vanish is cloned into `DroppedFiles.folder` during the drop.
@MainActor struct DroppedItems {
    enum Source {
        /// Cloned into the folder during the drop.
        case copy(URL, original: URL)
        /// Read where it is.
        case file(URL)
        /// A promised file on its way into the folder.
        case promise(PromisedFile)
        /// Image data, as browsers and Photos give it: read through the item provider, as before.
        case provider(NSItemProvider)
        /// A folder: nothing to attach.
        case folder(name: String)
        /// Nothing in it could be read.
        case unreadable(name: String?)
    }

    var sources: [Source]
    let folder: URL

    /// Before the drop's handler returns.
    static func capture(_ providers: [NSItemProvider], into folder: URL = DroppedFiles.folder) -> DroppedItems {
        #if os(macOS)
            capture(NSPasteboard(name: .drag), providers: providers, into: folder)
        #else
            DroppedItems(sources: providers.map { .provider($0) }, folder: folder)
        #endif
    }

    /// Reads each, the size limit checked first: `limit` is the most any one file may take, `nil`
    /// for no limit (exports to bring over, read here and never sent). `keeps`: a copy that can't
    /// be attached is kept for the notice to offer; without a notice to tell of it, it goes at once.
    func load(limit: Int? = Attachment.fileSizeLimit, keeps: Bool = true) async -> AttachmentIntake {
        var attachments: [Attachment] = []
        var problems: [Problem] = []
        var originals: [Attachment.ID: URL] = [:]
        // Off the Mac nothing could show a copy or clean it up: none is kept.
        #if os(macOS)
            let keeps = keeps
        #else
            let keeps = false
        #endif
        for source in sources {
            switch await Self.read(source, limit: limit, keeps: keeps) {
            case .success(let attachment):
                Trace.event("attach.read.item", "ok=1 bytes=\(attachment.data.count)")
                if case .file(let url) = source, !DroppedFiles.isTemporary(url) { originals[attachment.id] = url }
                attachments.append(attachment)
            case .failure(let problem):
                Trace.event("attach.read.item", "ok=0 reason=\(problem.traced) kept=\(problem.kept == nil ? 0 : 1)")
                problems.append(problem)
            }
        }
        Trace.event("attach.read", "attached=\(attachments.count) failed=\(problems.count)")
        return AttachmentIntake(attachments: attachments, notice: Problem.notice(problems), originals: originals)
    }

    /// What a drop read goes to: the chat it was dropped on. If that chat is no longer the one
    /// open, its files are kept as copies and the notice says so where you are now, since a chat
    /// keeps no attachments of its own while it's closed.
    /// `open` is `nil` once the chat's pane has gone: a room picked, the window closed.
    nonisolated static func deliver(
        _ intake: AttachmentIntake, droppedOn chat: Contact.ID, open: Contact.ID?, keepIn folder: URL
    ) async -> AttachmentIntake {
        guard open != chat, !intake.attachments.isEmpty else { return intake }
        Trace.event("attach.drop.left", "files=\(intake.attachments.count) pane=\(open == nil ? 0 : 1)")
        // Off the main thread: a copy can be 50 MB.
        let problems = await Task.detached(priority: .userInitiated) {
            intake.attachments.map { attachment in
                if let original = intake.originals[attachment.id], !DroppedFiles.isTemporary(original) {
                    return Problem(name: attachment.name, reason: .chatLeft, kept: original, copied: false)
                }
                #if os(macOS)
                    return Problem(
                        name: attachment.name, reason: .chatLeft, kept: DroppedFiles.keep(attachment, in: folder))
                #else
                    return Problem(name: attachment.name, reason: .chatLeft)
                #endif
            }
        }.value
        var notice = Problem.notice(problems)
        if let earlier = intake.notice, let left = notice {
            notice = AttachmentNotice(text: left.text + " " + earlier.text, kept: left.kept + earlier.kept)
        }
        return AttachmentIntake(attachments: [], notice: notice)
    }

    // MARK: Reading

    private static func read(_ source: Source, limit: Int?, keeps: Bool) async -> Result<Attachment, Problem> {
        switch source {
        case .copy(let copy, let original):
            let result = await read(file: copy, limit: limit)
            return settle(copy, keeping: keeps && DroppedFiles.isTemporary(original), result)
        case .file(let url):
            return await read(file: url, limit: limit)
        case .promise(let promise):
            switch await promise.landed() {
            case .success(let url):
                // Received into a folder of ours: it exists nowhere else.
                return settle(url, keeping: keeps, await read(file: url, limit: limit))
            case .failure:
                promise.discard()
                return .failure(Problem(name: promise.name, reason: .unreadable))
            }
        case .provider(let provider):
            let name = provider.suggestedName
            guard let attachment = await AttachmentLoader.load([provider]).first else {
                return .failure(Problem(name: name, reason: .unreadable))
            }
            return fits(attachment, limit: limit)
        case .folder(let name):
            return .failure(Problem(name: name, reason: .folder))
        case .unreadable(let name):
            return .failure(Problem(name: name, reason: .unreadable))
        }
    }

    nonisolated static func read(file url: URL, limit: Int?) async -> Result<Attachment, Problem> {
        let name = url.lastPathComponent
        let values = try? url.resourceValues(forKeys: [.fileSizeKey, .isDirectoryKey])
        if values?.isDirectory == true { return .failure(Problem(name: name, reason: .folder)) }
        // Not read at all: a long screen recording can be gigabytes.
        if let limit, values?.fileSize ?? 0 > limit { return .failure(Problem(name: name, reason: .tooLarge(limit))) }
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

    /// A copy goes once it's attached. One that couldn't be is kept only when `keeping`: its
    /// original is gone or about to be, and a notice will offer it.
    private static func settle(
        _ copy: URL, keeping: Bool, _ result: Result<Attachment, Problem>
    ) -> Result<Attachment, Problem> {
        let holder = copy.deletingLastPathComponent()
        guard case .failure(var problem) = result, keeping, FileManager.default.fileExists(atPath: copy.path) else {
            try? FileManager.default.removeItem(at: holder)
            return result
        }
        problem.kept = copy
        return .failure(problem)
    }
}

/// A file a drag promised (`NSFilePromiseReceiver`), written into a folder of ours by its source
/// after the drop; `landed` waits for it.
final class PromisedFile: @unchecked Sendable {
    struct TimedOut: Error {}

    let name: String?
    /// The folder of its own it lands in, deleted if it's given up on.
    let holder: URL?
    private let lock = NSLock()
    private var result: Result<URL, Error>?
    private var waiting: CheckedContinuation<Result<URL, Error>, Never>?

    init(name: String?, holder: URL? = nil) {
        self.name = name
        self.holder = holder
    }

    /// `false` when it came too late: given up on already, so the caller deletes what landed.
    @discardableResult func land(_ result: Result<URL, Error>) -> Bool {
        lock.lock()
        guard self.result == nil else {
            lock.unlock()
            return false
        }
        self.result = result
        let waiting = waiting
        self.waiting = nil
        lock.unlock()
        waiting?.resume(returning: result)
        return true
    }

    /// Given up on: nothing of it is kept, and a file landing later goes too.
    func discard() {
        land(.failure(TimedOut()))
        if let holder { try? FileManager.default.removeItem(at: holder) }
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
