import Foundation

/// What the share extension needs to pick a chat and send without the app: the gateway in use, and
/// its Bots and rooms with the ones you message most first. The app writes it to the shared folder
/// (`AppModel.publishShareTargets`); it holds no messages, previews or pictures.
public struct ShareTargets: Codable, Equatable, Sendable {
    /// Names this gateway in what the share sheet hands back (`SharedItem.Target.gateway`) and in
    /// the suggestions the system shows (`conversationID`): a hash, so the address isn't spelled out.
    public let key: String
    public let gateway: GatewayAddress
    /// In the order the picker shows them.
    public let contacts: [Contact]
    /// The app reaches the gateway through its built-in Tailscale, which runs only inside the app.
    public let onlyTheAppReaches: Bool
    /// The made-up gateway of a demo run: the app sends, never the extension.
    public let isDemo: Bool

    public init(
        key: String, gateway: GatewayAddress, contacts: [Contact], onlyTheAppReaches: Bool = false,
        isDemo: Bool = false
    ) {
        self.key = key
        self.gateway = gateway
        self.contacts = contacts.map(Self.bare)
        self.onlyTheAppReaches = onlyTheAppReaches
        self.isDemo = isDemo
    }

    /// Only what the picker draws and the send needs.
    private static func bare(_ contact: Contact) -> Contact {
        Contact(
            id: contact.id, name: contact.name, kind: contact.kind, tint: contact.tint, isPinned: contact.isPinned,
            chatID: contact.chatID,
            details: contact.kind == .agent ? AgentDetails(profile: contact.details?.profile ?? contact.id) : nil)
    }

    // MARK: - Suggestions

    /// The conversation a suggestion in the share sheet's top row names: this gateway, then the chat.
    public func conversationID(for contact: Contact) -> String { Self.conversationID(key: key, contactID: contact.id) }

    public static func conversationID(key: String, contactID: Contact.ID) -> String { key + "/" + contactID }

    /// The conversation a notification names, the same ID the share sheet's suggestions use.
    public static func conversationID(for gateway: GatewayAddress, contactID: Contact.ID) -> String {
        conversationID(key: key(for: gateway), contactID: contactID)
    }

    /// The Bot or room a suggestion picked, when it's one of this gateway's.
    public func contact(forConversation id: String?) -> Contact? {
        guard let id, id.hasPrefix(key + "/") else { return nil }
        let contactID = String(id.dropFirst(key.count + 1))
        return contacts.first { $0.id == contactID }
    }
}

/// How often you message each Bot and room lately, for the share sheet's order. Each message adds
/// one, and the total halves every two weeks, so a Bot you used to message a lot gives way.
public struct ShareRanking: Codable, Equatable, Sendable {
    struct Entry: Codable, Equatable, Sendable {
        var score: Double
        var last: Date
    }

    static let halfLife: TimeInterval = 14 * 24 * 3600
    /// Below this (one message about two months ago) a chat isn't one you message.
    static let floor = 0.05

    var entries: [Contact.ID: Entry] = [:]

    public init() {}

    public mutating func record(_ id: Contact.ID, at now: Date = .now) {
        entries[id] = Entry(score: score(of: id, at: now) + 1, last: now)
        entries = entries.filter { score(of: $0.key, at: now) >= Self.floor }
    }

    func score(of id: Contact.ID, at now: Date) -> Double {
        guard let entry = entries[id] else { return 0 }
        return entry.score * pow(0.5, max(0, now.timeIntervalSince(entry.last)) / Self.halfLife)
    }

    /// `contacts` with the ones you message most first; the rest keep their order after them.
    public func ordered(_ contacts: [Contact], at now: Date = .now) -> [Contact] {
        let scored = contacts.enumerated().map { ($0.offset, $0.element, score(of: $0.element.id, at: now)) }
        return scored.sorted { lhs, rhs in
            let left = lhs.2 >= Self.floor ? lhs.2 : 0
            let right = rhs.2 >= Self.floor ? rhs.2 : 0
            return left != right ? left > right : lhs.0 < rhs.0
        }
        .map(\.1)
    }

    /// Forgets a Bot that's gone, or renamed to another ID.
    mutating func forget(_ id: Contact.ID) {
        entries[id] = nil
    }
}
