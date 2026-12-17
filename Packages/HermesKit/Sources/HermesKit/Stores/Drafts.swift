import Foundation
import Observation
import os

/// A quote waiting above a message box: a message you're replying to, or words you picked from
/// one, with what you said to it. The message box's `QuotedMessage`, as a draft keeps it.
public struct DraftQuote: Codable, Hashable, Sendable {
    public var author: String
    public var excerpt: String
    public var mention: String?
    public var lines: [String]
    public var note: String

    public init(author: String, excerpt: String, mention: String?, lines: [String], note: String) {
        self.author = author
        self.excerpt = excerpt
        self.mention = mention
        self.lines = lines
        self.note = note
    }
}

/// What you've typed and not sent, the quotes you're replying to and the messages you pinned, for
/// each chat and room, and the messages each chat holds to send once it's connected
/// (`ChatThread+Outbox.swift`), and the chats each Bot was started over from (`EarlierChat`). It
/// never goes to the gateway, so your other devices don't have it.
/// On disk it lives in Application Support, because the system may empty Caches; it's left out of
/// backups, and deleted on sign-out.
@MainActor
public final class Drafts {
    /// One chat's draft, watched on its own: typing in one chat used to redraw the message box of
    /// every chat kept built, since they all read one dictionary.
    @MainActor @Observable final class Entry {
        var text = ""
        var quotes: [DraftQuote] = []
        var pins: [PinnedMessage] = []
        /// How often `text` changed, back to the same words included. Not watched.
        @ObservationIgnored var edits = 0
    }

    /// Made on first read, so a message box watches its entry before anything is typed in it.
    private var entries: [Contact.ID: Entry] = [:]
    /// Messages waiting to send, by chat. Not watched: the chat shows its own copy.
    private var outboxes: [Contact.ID: [QueuedMessage]] = [:]
    /// The chats each Bot was started over from, newest first. Not watched: the chat shows its own copy.
    private var earlier: [Contact.ID: [EarlierChat]] = [:]
    /// `nil` keeps drafts only while the app runs, as the demo does.
    private let directory: URL?
    private var gateway: GatewayAddress?
    /// A change waiting to be written.
    private var pendingSave: Task<Void, Never>?
    /// The file is there but couldn't be read, as when iOS starts the app before the phone was
    /// first unlocked: it isn't saved over, as it may hold the only copy of a message waiting to
    /// send, and it's read again at the next save.
    private var unreadable = false
    /// Set by the app: what couldn't be read at first was read now, waiting messages included.
    var recovered: (() -> Void)?

    private static let log = Logger(subsystem: "UsualBot", category: "drafts")

    static var deviceDirectory: URL {
        URL.applicationSupportDirectory.appending(path: "UsualBot/Drafts", directoryHint: .isDirectory)
    }

    init(directory: URL? = nil) {
        self.directory = directory
    }

    /// The text in `id`'s message box; empty when there is none.
    public subscript(id: Contact.ID) -> String {
        get { entry(id).text }
        set {
            guard newValue != self[id] else { return }
            entry(id).text = newValue
            entry(id).edits += 1
            saveSoon()
        }
    }

    /// How often the text in `id`'s message box changed, without watching it: a chat opening at
    /// its NEW line asks whether you typed since, even if you then deleted it.
    public func edits(of id: Contact.ID) -> Int { entry(id).edits }

    /// The quotes waiting above `id`'s message box, oldest first.
    public subscript(quotes id: Contact.ID) -> [DraftQuote] {
        get { entry(id).quotes }
        set {
            guard newValue != self[quotes: id] else { return }
            entry(id).quotes = newValue
            saveSoon()
        }
    }

    /// The messages `id` holds to send, oldest first. Written at once, not half a second later: a
    /// message that's been sent is gone from the box, so this is its only copy.
    subscript(outbox id: Contact.ID) -> [QueuedMessage] {
        get { outboxes[id] ?? [] }
        set {
            guard newValue != self[outbox: id] else { return }
            outboxes[id] = newValue.isEmpty ? nil : newValue
            saveSoon()
            save()
        }
    }

    /// The chats `id` was started over from, newest first (`EarlierChat`). Written at once: the
    /// gateway keeps no other way to find them.
    subscript(earlier id: Contact.ID) -> [EarlierChat] {
        get { earlier[id] ?? [] }
        set {
            guard newValue != self[earlier: id] else { return }
            earlier[id] = newValue.isEmpty ? nil : newValue
            saveSoon()
            save()
        }
    }

    /// The messages pinned in `id`, in the order you pinned them.
    public subscript(pins id: Contact.ID) -> [PinnedMessage] {
        get { entry(id).pins }
        set {
            guard newValue != self[pins: id] else { return }
            entry(id).pins = newValue
            saveSoon()
        }
    }

    private func entry(_ id: Contact.ID) -> Entry {
        if let entry = entries[id] { return entry }
        let entry = Entry()
        entries[id] = entry
        return entry
    }

    /// Puts these drafts in place of all the others, telling only the message boxes whose draft changed.
    private func show(
        texts: [Contact.ID: String], quotes: [Contact.ID: [DraftQuote]], outboxes: [Contact.ID: [QueuedMessage]] = [:],
        pins: [Contact.ID: [PinnedMessage]] = [:], earlier: [Contact.ID: [EarlierChat]] = [:]
    ) {
        self.outboxes = outboxes
        self.earlier = earlier
        for id in Set(entries.keys).union(texts.keys).union(quotes.keys).union(pins.keys) {
            let entry = entry(id)
            entry.text = texts[id] ?? ""
            entry.quotes = quotes[id] ?? []
            entry.pins = pins[id] ?? []
        }
    }

    /// The file: a chat's quotes beside its text. Files written before quotes were kept hold the
    /// texts alone, as a plain dictionary.
    private struct Stored: Codable {
        var texts: [Contact.ID: String]
        var quotes: [Contact.ID: [DraftQuote]]
        /// Optional, so files from before the outbox still load.
        var outbox: [Contact.ID: [QueuedMessage]]?
        /// Missing from files written before pins were kept.
        var pins: [Contact.ID: [PinnedMessage]]?
        /// Missing from files written before chats could start over.
        var earlier: [Contact.ID: [EarlierChat]]?
    }

    /// Writes a change that's still waiting, before the app goes away.
    public func save() {
        guard pendingSave != nil else { return }
        pendingSave?.cancel()
        pendingSave = nil
        guard let url = fileURL, var directory else { return }
        guard !unreadable || recover(from: url) else {
            Self.log.error("Drafts aren't readable yet, so they weren't saved")
            return
        }
        // Spaces and line breaks alone aren't a draft worth keeping.
        let kept = Stored(
            texts: entries.compactMapValues { $0.text.nonBlank != nil ? $0.text : nil },
            quotes: entries.compactMapValues { $0.quotes.isEmpty ? nil : $0.quotes },
            outbox: outboxes.isEmpty ? nil : outboxes,
            pins: entries.compactMapValues { $0.pins.isEmpty ? nil : $0.pins },
            earlier: earlier.isEmpty ? nil : earlier)
        do {
            guard
                !kept.texts.isEmpty || !kept.quotes.isEmpty || kept.outbox != nil || kept.pins?.isEmpty == false
                    || kept.earlier != nil
            else {
                if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
                return
            }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            // On the folder: an atomic write replaces the file, and with it anything set on the file.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? directory.setResourceValues(values)
            // Readable once the phone has been unlocked since it started, so a background launch
            // doesn't find it empty.
            try JSONEncoder().encode(kept).write(
                to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            Self.log.error("Couldn't save drafts: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Reads what this device keeps for `gateway`.
    func load(for gateway: GatewayAddress) {
        self.gateway = gateway
        guard let url = fileURL else { return }
        let data = try? Data(contentsOf: url)
        unreadable = data == nil && FileManager.default.fileExists(atPath: url.path)
        if let data, let stored = try? JSONDecoder().decode(Stored.self, from: data) {
            show(
                texts: stored.texts, quotes: stored.quotes, outboxes: stored.outbox ?? [:], pins: stored.pins ?? [:],
                earlier: stored.earlier ?? [:])
        } else {
            show(
                texts: data.flatMap { try? JSONDecoder().decode([Contact.ID: String].self, from: $0) } ?? [:],
                quotes: [:])
        }
    }

    /// Reads the file again if it couldn't be read at load.
    func readAgainIfUnreadable() {
        guard unreadable, let url = fileURL else { return }
        _ = recover(from: url)
    }

    /// Reads the file that couldn't be read at load, keeping what changed since where both have
    /// something. `false` while it still can't be read.
    private func recover(from url: URL) -> Bool {
        guard let data = try? Data(contentsOf: url) else { return false }
        unreadable = false
        guard let stored = try? JSONDecoder().decode(Stored.self, from: data) else { return true }
        for (id, text) in stored.texts where entry(id).text.isEmpty { entry(id).text = text }
        for (id, quotes) in stored.quotes where entry(id).quotes.isEmpty { entry(id).quotes = quotes }
        for (id, pins) in stored.pins ?? [:] where entry(id).pins.isEmpty { entry(id).pins = pins }
        for (id, waiting) in stored.outbox ?? [:] where outboxes[id] == nil { outboxes[id] = waiting }
        for (id, chats) in stored.earlier ?? [:] {
            let known = Set(earlier[id]?.map(\.id) ?? [])
            earlier[id, default: []] += chats.filter { !known.contains($0.id) }
        }
        recovered?()
        return true
    }

    /// Forgets everything on signing out.
    func clear() {
        pendingSave?.cancel()
        pendingSave = nil
        unreadable = false
        if let url = fileURL { try? FileManager.default.removeItem(at: url) }
        show(texts: [:], quotes: [:])
        gateway = nil
    }

    /// Lets go of this gateway's, saved for coming back to it.
    func unload() {
        save()
        unreadable = false
        show(texts: [:], quotes: [:])
        gateway = nil
    }

    /// A Bot renamed on the gateway keeps its draft, pins and earlier chats.
    func move(from old: Contact.ID, to new: Contact.ID) {
        if let waiting = outboxes.removeValue(forKey: old) {
            outboxes[new, default: []] += waiting
            saveSoon()
        }
        if let chats = earlier.removeValue(forKey: old) {
            earlier[new, default: []] += chats
            saveSoon()
        }
        guard let from = entries[old], !from.text.isEmpty || !from.quotes.isEmpty || !from.pins.isEmpty else { return }
        let to = entry(new)
        if to.text.isEmpty { to.text = from.text }
        if to.quotes.isEmpty { to.quotes = from.quotes }
        if to.pins.isEmpty { to.pins = from.pins }
        from.text = ""
        from.quotes = []
        from.pins = []
        saveSoon()
    }

    /// Drops the draft and pins of a Bot or room that's gone.
    func forget(_ id: Contact.ID) {
        if outboxes.removeValue(forKey: id) != nil { saveSoon() }
        if earlier.removeValue(forKey: id) != nil { saveSoon() }
        guard let entry = entries[id], !entry.text.isEmpty || !entry.quotes.isEmpty || !entry.pins.isEmpty
        else { return }
        entry.text = ""
        entry.quotes = []
        entry.pins = []
        saveSoon()
    }

    /// Typing writes at most twice a second, so a quit that isn't a clean one loses half a
    /// second at most.
    private func saveSoon() {
        guard pendingSave == nil else { return }
        pendingSave = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            self?.save()
        }
    }

    private var fileURL: URL? {
        guard let directory, let gateway else { return nil }
        return directory.appending(path: gateway.fileName)
    }
}
