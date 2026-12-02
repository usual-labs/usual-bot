import Foundation
import Observation
import os

/// A message written while the gateway couldn't be reached, waiting to go out. It keeps one ID for
/// its whole life, which is the `submission_id` (a chat) or `event_id` (a room) it's sent under, so
/// sending it again after a doubt can't make a second message.
public struct OutboxMessage: Identifiable, Equatable, Sendable, Codable {
    public enum Status: Equatable, Sendable, Codable {
        /// Not sent yet.
        case waiting
        /// An attempt began and no answer came: in flight now, or the app ended before it did.
        case sending
        /// The gateway answered that it won't take it. Nothing behind it is sent until you Retry or
        /// Remove it.
        case rejected(String)
        /// An attempt ended without an answer on a gateway that can't tell a second try from a new
        /// message, so it may have gone out. Nothing behind it is sent until you decide.
        case unsure
    }

    public let id: String
    public var text: String
    /// When you wrote it, which stays however long it waits.
    public let written: Date
    public internal(set) var status: Status = .waiting

    init(id: String = UUID().uuidString.lowercased(), text: String, written: Date = .now) {
        self.id = id
        self.text = text
        self.written = written
    }

    /// Stops the messages written after it from going out.
    public var blocksTheRest: Bool {
        switch status {
        case .rejected, .unsure: true
        case .waiting, .sending: false
        }
    }
}

extension GatewayError {
    /// The gateway turned a message down: it answered, and not with something about the moment (it's
    /// restarting, busy, full or can't reach its storage), after which the same message is taken.
    static func turnsDownMessage(_ error: any Error) -> Bool {
        guard case GatewayError.rpc(let code, let message) = error else { return false }
        // The dashboard's rooms: no room worker yet, or the gateway holding the room isn't ready.
        if code == 4123 || code == 5124 { return false }
        let passing = [
            "runtime_draining", "runtime_retired", "runtime_coordination_required", "storage_unavailable",
            "session_busy", "queue_full",
        ]
        return !passing.contains { CanonicalRefusal.describe($0, detail: nil) == message }
    }
}

/// The messages written offline in each chat and room, oldest first, on this device only. They're
/// your words and not yet anywhere else, so like drafts they live in Application Support (the
/// system may empty Caches) and are left out of backups. A change is written at once, because an
/// attempt is recorded before it's made, and the file is readable after the first unlock rather
/// than only while unlocked: a send that finishes with the phone locked still has to record that
/// it went, or the next launch would send it again. Signing out deletes them; a sign-in that
/// expired doesn't.
@MainActor
@Observable
public final class Outbox {
    private var messages: [Contact.ID: [OutboxMessage]] = [:]
    /// `nil` keeps them only while the app runs, as the demo does.
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var gateway: GatewayAddress?
    /// Goes up whenever another gateway's messages replace these, so a send under way for the
    /// last one can tell it's no longer talking about what's here.
    @ObservationIgnored private(set) var generation = 0

    private static let log = Logger(subsystem: "UsualBot", category: "outbox")

    static var deviceDirectory: URL {
        URL.applicationSupportDirectory.appending(path: "UsualBot/Outbox", directoryHint: .isDirectory)
    }

    init(directory: URL? = nil) {
        self.directory = directory
    }

    /// What waits in `id`, oldest first.
    public subscript(id: Contact.ID) -> [OutboxMessage] { messages[id] ?? [] }

    func append(_ message: OutboxMessage, to id: Contact.ID) {
        messages[id, default: []].append(message)
        save()
    }

    func setStatus(_ status: OutboxMessage.Status, of messageID: String, in id: Contact.ID) {
        guard let index = messages[id]?.firstIndex(where: { $0.id == messageID }),
            messages[id]?[index].status != status
        else { return }
        messages[id]?[index].status = status
        save()
    }

    func remove(_ messageID: String, from id: Contact.ID) {
        guard let index = messages[id]?.firstIndex(where: { $0.id == messageID }) else { return }
        messages[id]?.remove(at: index)
        if messages[id]?.isEmpty == true { messages[id] = nil }
        save()
    }

    /// A Bot renamed on the gateway keeps what waits for it.
    func move(from old: Contact.ID, to new: Contact.ID) {
        guard let waiting = messages.removeValue(forKey: old) else { return }
        messages[new, default: []] += waiting
        save()
    }

    /// Drops what waits for a Bot or room that's gone.
    func forget(_ id: Contact.ID) {
        guard messages.removeValue(forKey: id) != nil else { return }
        save()
    }

    // MARK: - On disk

    private func save() {
        guard let url = fileURL, var directory else { return }
        do {
            guard !messages.isEmpty else {
                if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
                return
            }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            // On the folder: an atomic write replaces the file, and with it anything set on the file.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? directory.setResourceValues(values)
            let options: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
            try JSONEncoder().encode(messages).write(to: url, options: options)
        } catch {
            Self.log.error("Couldn't save the outbox: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Reads what this device keeps for `gateway`.
    func load(for gateway: GatewayAddress) {
        self.gateway = gateway
        generation += 1
        messages = [:]
        guard let url = fileURL, let data = try? Data(contentsOf: url) else { return }
        messages = (try? JSONDecoder().decode([Contact.ID: [OutboxMessage]].self, from: data)) ?? [:]
    }

    /// Forgets everything on signing out.
    func clear() {
        if let url = fileURL { try? FileManager.default.removeItem(at: url) }
        messages = [:]
        gateway = nil
        generation += 1
    }

    /// Lets go of this gateway's, kept on disk for coming back to it.
    func unload() {
        messages = [:]
        gateway = nil
        generation += 1
    }

    private var fileURL: URL? {
        guard let directory, let gateway else { return nil }
        return directory.appending(path: gateway.fileName)
    }
}
