import CryptoKit
import Foundation

/// A link you copied to a chat or room, or to one message in it (Copy Link):
/// `usualbot://chat/<id>?gateway=<tag>&row=<row>`, or `…&at=<time>` for a message the gateway
/// hasn't numbered here yet. It holds IDs and a hash of the gateway's address, never words, so it
/// can't leak a conversation; it works only on a device signed in to that gateway.
public struct ChatLink: Equatable, Sendable {
    public var chat: Contact.ID
    /// One message in it; `nil` for the chat itself.
    public var message: MessageRef?
    /// Which gateway it's on (`GatewayAddress.linkTag`); `nil` in links from before there were tags.
    public var gateway: String?

    public init(chat: Contact.ID, message: MessageRef? = nil, gateway: String? = nil) {
        self.chat = chat
        self.message = message
        self.gateway = gateway
    }

    /// The link to paste.
    public var url: URL? {
        var parts = URLComponents()
        parts.scheme = "usualbot"
        parts.host = "chat"
        parts.path = "/" + chat
        var query: [URLQueryItem] = []
        if let gateway { query.append(URLQueryItem(name: "gateway", value: gateway)) }
        switch message {
        case .row(let row): query.append(URLQueryItem(name: "row", value: String(row)))
        case .time(let date):
            query.append(URLQueryItem(name: "at", value: String(format: "%.3f", date.timeIntervalSince1970)))
        case nil: break
        }
        parts.queryItems = query.isEmpty ? nil : query
        return parts.url
    }

    /// Reads the copied-link parts of a chat link's query; `nil` when it has none of them, so it's
    /// an ordinary chat link (`AppLink.chat`).
    init?(chat: Contact.ID, query: [URLQueryItem]) {
        func value(_ name: String) -> String? { query.first { $0.name == name }?.value?.nonBlank }
        let gateway = value("gateway")
        let message: MessageRef? =
            if let row = value("row").flatMap(Int.init) {
                .row(row)
            } else if let at = value("at").flatMap(Double.init), at.isFinite, at > 0 {
                .time(Date(timeIntervalSince1970: at))
            } else {
                nil
            }
        guard gateway != nil || message != nil else { return nil }
        self.init(chat: chat, message: message, gateway: gateway)
    }
}

/// Which message a link names: the gateway's row for it, or, for one that arrived live and has no
/// row here yet, when it was said. Item IDs start again each time a chat loads, so neither is one.
public enum MessageRef: Equatable, Sendable {
    case row(Int)
    case time(Date)

    /// How far apart this device's time for a live message and the gateway's time for it after a
    /// reload can be, and still be the same message.
    static let timeSlack: TimeInterval = 90

    /// `item`'s reference; `nil` for what isn't a message, or has neither row nor time.
    public init?(_ item: TranscriptItem) {
        guard item.isLinkable else { return nil }
        if let row = item.rowID {
            self = .row(row)
        } else if let date = item.date {
            self = .time(date)
        } else {
            return nil
        }
    }

    /// The item it names among `items`; `nil` when that message isn't loaded here.
    public func itemID(in items: [TranscriptItem]) -> TranscriptItem.ID? {
        switch self {
        case .row(let row):
            return items.last { $0.rowID == row }?.id
        case .time(let date):
            let near = items.filter(\.isLinkable).compactMap { item -> (id: Int, gap: TimeInterval)? in
                guard let other = item.date else { return nil }
                let gap = abs(other.timeIntervalSince(date))
                return gap <= Self.timeSlack ? (item.id, gap) : nil
            }
            return near.min { $0.gap < $1.gap }?.id
        }
    }
}

extension TranscriptItem {
    /// A message a link can name: what you, a Bot, a room member, a routine or a background task
    /// said; not tool lines or notices.
    public var isLinkable: Bool {
        switch content {
        case .user, .assistant, .member, .routine, .background: true
        default: false
        }
    }
}

extension GatewayAddress {
    /// The gateway's name in a link: the first 12 hex digits of an unsalted hash of its address.
    /// It doesn't spell the address out, but it doesn't hide it either: an IP address, such as a
    /// tailnet one, is found again from the tag by trying every one. Another device knows it only
    /// if it signed in at the same address. `SavedGateway.id` is random, but made on each device.
    public var linkTag: String {
        var normal = baseURL.absoluteString
        if var parts = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) {
            let (scheme, host) = (parts.scheme?.lowercased(), parts.host?.lowercased())
            parts.scheme = scheme
            parts.host = host
            normal = parts.string ?? normal
        }
        let digest = SHA256.hash(data: Data(normal.utf8))
        return digest.prefix(6).map { String(format: "%02x", $0) }.joined()
    }
}
