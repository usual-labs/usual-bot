import Foundation
import UniformTypeIdentifiers

/// What another app handed over: text, web links and files, and what couldn't be taken, as the Mac
/// app sorts them (`SharedContent` in Packages/HermesKit, `ShareLoader` in UsualUI).
struct SharedContent: Sendable {
    /// The folder the app takes it from: its files are copied straight in, as they can be 50 MB.
    let folder: URL
    private var texts: [String] = []
    private var links: [URL] = []
    private(set) var files: [String] = []
    /// Why some of it was left out, one plain sentence each.
    private(set) var problems: [String] = []

    var isEmpty: Bool { texts.isEmpty && links.isEmpty && files.isEmpty }
    var hasLinks: Bool { !links.isEmpty }

    /// What goes in the message: the text, then the links. A link the text already spells out isn't repeated.
    var message: String {
        let extra = links.map(\.absoluteString).filter { link in !texts.contains { $0.contains(link) } }
        return (texts + extra).joined(separator: "\n\n")
    }

    init() throws {
        guard let shared = SharedFolder.url else { throw SharedFolder.Unavailable() }
        folder = shared.appending(path: "Incoming/\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    // MARK: - Reading

    private enum Kind {
        case file(UTType)
        case link
        case text
        case unsupported
    }

    /// A file wins over a link or text: a text file from Finder offers plain text too, and should
    /// arrive as the file. A web link comes before text, since Safari offers a page as both.
    private static func kind(of types: [UTType]) -> Kind {
        let isFile = types.contains { $0.conforms(to: .fileURL) }
        let payload = types.first {
            !$0.conforms(to: .url) && ($0.conforms(to: .data) || $0.conforms(to: .package))
                && (isFile || !$0.conforms(to: .text))
        }
        if let payload { return .file(payload) }
        if isFile { return .file(.data) }
        if types.contains(where: { $0.conforms(to: .url) }) { return .link }
        if types.contains(where: { $0.conforms(to: .text) }) { return .text }
        return .unsupported
    }

    @MainActor mutating func add(_ items: [NSExtensionItem]) async {
        let providers = items.flatMap { $0.attachments ?? [] }
        var refused = 0
        for provider in providers {
            switch Self.kind(of: provider.registeredContentTypes) {
            case .file(let type):
                switch await copy(of: provider, type: type) {
                case .taken(let name): files.append(name)
                case .tooLarge(let words): problems.append(words)
                case .unreadable: refused += 1
                }
            case .link:
                if let link = await object(URL.self, of: provider) {
                    if !links.contains(link) { links.append(link) }
                } else {
                    refused += 1
                }
            case .text:
                if let text = await object(String.self, of: provider) { addText(text) } else { refused += 1 }
            case .unsupported: refused += 1
            }
        }
        // Safari gives a selection as the item's own text.
        if isEmpty { items.compactMap { $0.attributedContentText?.string }.forEach { addText($0) } }
        guard refused > 0 else { return }
        problems.append(
            providers.count == 1
                ? String(localized: "Usual Bot can’t take this kind of item.")
                : String(localized: "Usual Bot can’t take \(refused) of these, so they’re left out."))
    }

    private mutating func addText(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty, !texts.contains(text) { texts.append(text) }
    }

    @MainActor private func object<T: _ObjectiveCBridgeable>(_ type: T.Type, of provider: NSItemProvider) async -> T?
    where T._ObjectiveCType: NSItemProviderReading, T: Sendable {
        guard provider.canLoadObject(ofClass: type) else { return nil }
        return await withCheckedContinuation { done in
            _ = provider.loadObject(ofClass: type) { value, _ in done.resume(returning: value) }
        }
    }

    private enum Copy: Sendable {
        case taken(String)
        case tooLarge(String)
        case unreadable
    }

    /// Copies the file beside the item; the provider's own is gone once this returns.
    @MainActor private func copy(of provider: NSItemProvider, type: UTType) async -> Copy {
        let suggested = provider.suggestedName
        let (folder, taken) = (folder, files)
        return await withCheckedContinuation { done in
            _ = provider.loadFileRepresentation(for: type) { url, _, _ in
                done.resume(
                    returning: url.map { Self.copy($0, to: folder, taken: taken, suggested: suggested, type: type) }
                        ?? .unreadable)
            }
        }
    }

    private static func copy(_ url: URL, to folder: URL, taken: [String], suggested: String?, type: UTType) -> Copy {
        let isScoped = url.startAccessingSecurityScopedResource()
        defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { return .unreadable }
        var name = name(for: url, suggested: suggested, type: type)
        if let problem = problem(withFileNamed: name, size: size, isImage: type.conforms(to: .image)) {
            return .tooLarge(problem)
        }
        // The app leaves out hidden names, and its own `item.json` can't be one of the files.
        if name.hasPrefix(".") || name == "item.json" { name = "Shared \(name)" }
        if taken.contains(name) { name = "\(taken.count + 1) \(name)" }
        do {
            try FileManager.default.copyItem(at: url, to: folder.appending(path: name))
            return .taken(name)
        } catch {
            return .unreadable
        }
    }

    /// Photos names its copies by an ID; the provider's suggested name is the one you know. A photo
    /// handed over as just "image" takes its type's extension, or it would reach the Bot as a file it
    /// can't see.
    private static func name(for url: URL, suggested: String?, type: UTType) -> String {
        let ending = url.pathExtension.isEmpty ? type.preferredFilenameExtension ?? "" : url.pathExtension
        let own = url.lastPathComponent + (url.pathExtension.isEmpty && !ending.isEmpty ? "." + ending : "")
        let base = suggested?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let hasIt = (base as NSString).pathExtension.caseInsensitiveCompare(ending) == .orderedSame
        let name = base.isEmpty ? own : ending.isEmpty || hasIt ? base : base + "." + ending
        return name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
    }

    private static func problem(withFileNamed name: String, size: Int, isImage: Bool) -> String? {
        let limit = isImage ? 25 : 50
        guard size > limit * 1024 * 1024 else { return nil }
        let megabytes = max(limit + 1, Int((Double(size) / 1024 / 1024).rounded()))
        let kind =
            isImage ? String(localized: "Images can be up to 25 MB.") : String(localized: "Files can be up to 50 MB.")
        return String(localized: "\(name) is \(megabytes) MB, so it’s left out. \(kind)")
    }

    // MARK: - Handing over

    struct Target: Encodable {
        let chat: String
        let name: String
        let gateway: String
    }

    /// What the app takes: `item.json`, written last, with the files beside it.
    private struct Item: Encodable {
        let text: String
        let files: [String]
        let to: Target?
    }

    /// Leaves it for the app, for `target` when you picked one, with what you typed before it.
    func leave(for target: Target?, note: String) throws {
        let note = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let text = [note, message].filter { !$0.isEmpty }.joined(separator: "\n\n")
        let item = try JSONEncoder().encode(Item(text: text, files: files, to: target))
        try item.write(to: folder.appending(path: "item.json"), options: .atomic)
    }

    func discard() {
        try? FileManager.default.removeItem(at: folder)
    }
}
