import Foundation

/// A file, image or link from a chat or room, for the Library: what it is, where it came from,
/// and the message to show it in.
public struct LibraryItem: Identifiable, Equatable, Sendable {
    public enum Kind: String, CaseIterable, Sendable {
        case image, file, link
    }

    public let contactID: Contact.ID
    /// The transcript item that holds it, for Show in Chat.
    public let itemID: Int
    public let author: MessageHit.Author
    /// When it was sent, when known: a cache written before times were kept has none.
    public let date: Date?
    public let kind: Kind
    /// A file's name, or a link's words (its address when it has none).
    public let title: String
    public let source: MediaSource
    /// Whose files a gateway path names: the chat's Bot, or a room reply's author. `nil` for a link,
    /// or a file whose owner isn't known here.
    public let profile: String?
    /// A file sent with a room message, kept by the room and read with `groups.attachment.download`
    /// (`AppModel.libraryData`). `source` then holds only its name.
    public let roomFile: RoomFile?
    /// Its place among the items found in the same message, so two in one message differ.
    let position: Int
    /// Its name and address folded, for search: computed once, not on every keystroke.
    private let folded: String

    init(
        contactID: Contact.ID, itemID: Int, author: MessageHit.Author, date: Date?, kind: Kind, title: String,
        source: MediaSource, profile: String?, roomFile: RoomFile? = nil, position: Int
    ) {
        self.contactID = contactID
        self.itemID = itemID
        self.author = author
        self.date = date
        self.kind = kind
        self.title = title
        self.source = source
        self.profile = profile
        self.roomFile = roomFile
        self.position = position
        let address =
            switch source {
            case .gateway(let path): roomFile == nil ? path : ""
            case .web(let url): url.absoluteString
            }
        folded = MessageSearch.fold(title + " " + address)
    }

    public var id: String { "\(contactID)#\(itemID)#\(position)" }

    /// The link's address, or the file's path on the gateway; a room file's name.
    public var address: String {
        switch source {
        case .gateway(let path): path
        case .web(let url): url.absoluteString
        }
    }

    /// A link's site, shown under its words.
    public var host: String? {
        guard case .web(let url) = source else { return nil }
        return url.host().map { $0.hasPrefix("www.") ? String($0.dropFirst(4)) : $0 }
    }

    /// Whether `query`'s words are all in its name, address or link words, ignoring case and accents.
    public func matches(_ query: String) -> Bool {
        let words = MessageSearch.fold(query).split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return true }
        return words.allSatisfy { folded.contains($0) }
    }
}

/// What the Library holds, and what it can't yet: chats this device has only part of.
public struct LibraryContents: Equatable, Sendable {
    /// Newest first; those with no time after, chats in order of last activity.
    public var items: [LibraryItem] = []
    /// Chats and rooms whose older messages aren't on this device, so their older items are missing.
    public var partial: [Contact.ID] = []
    /// Not connected: only what this device keeps is here.
    public var isOffline = false

    public init(items: [LibraryItem] = [], partial: [Contact.ID] = [], isOffline: Bool = false) {
        self.items = items
        self.partial = partial
        self.isOffline = isOffline
    }
}

/// Reads the files, images and links out of a message's text.
enum LibraryScan {
    struct Found: Equatable {
        let kind: LibraryItem.Kind
        let title: String
        let source: MediaSource
    }

    /// Image types that show as pictures; the same list the chat draws inline.
    static let imageExtensions: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "tif", "tiff"]

    /// What a message holds, in the order it names them, each once. `sent`: your message, whose
    /// files are its `@image:` and `@file:` lines; a reply's are its `MEDIA:` lines and pages it
    /// shows. Both can carry links. Nothing inside a fenced code block counts.
    static func items(in text: String, sent: Bool) -> [Found] {
        var found: [Found] = []
        let split = AttachmentRef.split(text)
        if sent {
            found += split.attachments.map { ref in
                Found(kind: kind(ofPath: ref.path, fallback: ref.kind), title: ref.name, source: .gateway(ref.path))
            }
        }
        var prose: [Substring] = []
        var inFence = false
        let body = sent ? split.text : text
        for line in body.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                inFence.toggle()
                continue
            }
            guard !inFence else { continue }
            if !sent, trimmed.hasPrefix("MEDIA:"), let path = unquoted(trimmed.dropFirst("MEDIA:".count)) {
                found.append(file(path))
            } else if !sent, let widget = WidgetDirective.parse(trimmed) {
                // A page the Bot runs in the message is a widget, not a file to keep.
                if !widget.isPage { found.append(file(widget.file)) }
            } else {
                prose.append(line)
            }
        }
        found += links(in: prose.joined(separator: "\n"))
        var seen = Set<MediaSource>()
        return found.filter { seen.insert($0.source).inserted }
    }

    private static func file(_ path: String) -> Found {
        Found(
            kind: kind(ofPath: path, fallback: .file), title: (path as NSString).lastPathComponent,
            source: .gateway(path))
    }

    private static func kind(ofPath path: String, fallback: Attachment.Kind) -> LibraryItem.Kind {
        let ext = (path as NSString).pathExtension.lowercased()
        return fallback == .image || imageExtensions.contains(ext) ? .image : .file
    }

    private static func unquoted(_ value: Substring) -> String? {
        var path = value.trimmingCharacters(in: .whitespaces)
        if let first = path.first, "`\"'".contains(first), path.count > 1, path.last == first {
            path = String(path.dropFirst().dropLast())
        }
        return path.isEmpty ? nil : path
    }

    /// Markdown images and links with their words, then addresses typed out bare. Only web
    /// addresses: a `mailto:` or an app's own link isn't something to keep.
    static func links(in text: String) -> [Found] {
        var found: [Found] = []
        let markdown = /(!?)\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/
        for match in text.matches(of: markdown) {
            guard let url = URL(string: String(match.output.3)) else { continue }
            let words = String(match.output.2).trimmingCharacters(in: .whitespaces)
            if match.output.1 == "!" {
                let name = url.lastPathComponent
                found.append(Found(kind: .image, title: words.isEmpty ? name : words, source: .web(url)))
            } else {
                found.append(Found(kind: .link, title: words.isEmpty ? url.absoluteString : words, source: .web(url)))
            }
        }
        var rest = text.replacing(markdown) { _ in " " }
        // Inline code isn't a link.
        rest = rest.replacing(/`[^`\n]*`/) { _ in " " }
        guard let detector else { return found }
        let range = NSRange(rest.startIndex..., in: rest)
        for result in detector.matches(in: rest, range: range) {
            guard let url = result.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { continue }
            found.append(Found(kind: .link, title: url.absoluteString, source: .web(url)))
        }
        return found
    }
}

extension LibraryScan {
    /// One for every message: making one compiles its patterns, far slower than a match. Matching
    /// only reads it, from any thread.
    nonisolated(unsafe) static let detector = try? NSDataDetector(
        types: NSTextCheckingResult.CheckingType.link.rawValue)
}

/// Each chat's Library items. A transcript that grew is read only from its last message on (which
/// is read again, in case it was replaced); any other change reads it all again.
@MainActor
final class LibraryIndex {
    struct Entry {
        let itemID: Int
        let author: MessageIndex.Author
        let date: Date?
        let position: Int
        let found: LibraryScan.Found
    }

    private struct Signature: Equatable {
        let count: Int
        let first: Int?
        let last: Int?
    }

    private var entries: [Contact.ID: (signature: Signature, items: [Entry])] = [:]

    /// `id`'s items, oldest first: from your messages and the Bots' replies, not tool steps.
    func items(of id: Contact.ID, items: [TranscriptItem]) -> [Entry] {
        let signature = Signature(count: items.count, first: items.first?.id, last: items.last?.id)
        var found: [Entry] = []
        var start = items.startIndex
        if let entry = entries[id] {
            if entry.signature == signature { return entry.items }
            // Grown at the end: the old messages are where they were, the old last one included.
            if entry.signature.first == signature.first, let last = entry.signature.last,
                entry.signature.count < items.count, items[entry.signature.count - 1].id == last
            {
                start = entry.signature.count - 1
                found = entry.items.filter { $0.itemID != last }
            }
        }
        for item in items[start...] {
            let author: MessageIndex.Author
            let text: String
            switch item.content {
            case .user(let body): (author, text) = (.you, body)
            case .assistant(let body): (author, text) = (.agent, body)
            case .member(let member, let body): (author, text) = (.member(id: member), body)
            default: continue
            }
            var sent = false
            if case .you = author { sent = true }
            for (position, thing) in LibraryScan.items(in: text, sent: sent).enumerated() {
                found.append(Entry(itemID: item.id, author: author, date: item.date, position: position, found: thing))
            }
        }
        entries[id] = (signature, found)
        return found
    }

    func keep(only ids: Set<Contact.ID>) {
        entries = entries.filter { ids.contains($0.key) }
    }
}
