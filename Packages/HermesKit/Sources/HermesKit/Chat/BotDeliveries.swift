import Foundation

/// A message this chat's Bot sent another Bot on the same gateway that hasn't been answered yet,
/// as Hermes keeps it (`bot_delivery.list`, Hermes 0.23.3 and later). Settled ones drop off the
/// list, so this is the record the chat's history lacks.
public struct BotDelivery: Equatable, Sendable {
    /// The other Bot's profile, and its @-handle.
    public let target: String
    public let handle: String
    /// The start of the message, whitespace squeezed, ending in `…` when cut.
    public let preview: String

    /// `nil` for one that failed: nothing is coming back from it.
    init?(_ row: JSONValue) {
        guard let state = row["state"]?.stringValue, Self.open.contains(state),
            let target = row["target"]?.stringValue?.nonBlank
        else { return nil }
        self.target = target.lowercased()
        handle = (row["target_handle"]?.stringValue ?? target).lowercased()
        preview = row["preview"]?.stringValue ?? ""
    }

    init(target: String, handle: String? = nil, preview: String = "") {
        self.target = target
        self.handle = handle ?? target
        self.preview = preview
    }

    private static let open: Set<String> = ["queued", "claimed", "working", "waiting_on_you"]

    /// Whether this is `ask`, to one of its Bots. The Bot may have named the other by profile,
    /// handle or name; the preview tells two messages to the same Bot apart.
    func covers(_ ask: BotAsk) -> Bool {
        let its: Set<String> = [target, handle]
        guard ask.to.contains(where: { !BotDelivery.names($0).isDisjoint(with: its) }) else { return false }
        let start = preview.hasSuffix("…") ? String(preview.dropLast()) : preview
        let message = ask.message.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return start.isEmpty || message.hasPrefix(start)
    }

    /// The ways a `message_agent` target can name a Bot here: `hermes` is the default profile, and
    /// `Dr. Foo` is `dr-foo`.
    static func names(_ target: String) -> Set<String> {
        let wanted = target.lowercased()
        let slug = wanted.split { !$0.isLetter && !$0.isNumber }.joined(separator: "-")
        return [wanted, slug, wanted == "hermes" ? "default" : wanted]
    }

    /// A `peer/agent` on another gateway: this gateway keeps no delivery for it.
    static func isRemote(_ target: String) -> Bool { target.contains("/") }
}

extension ChatThread {
    /// Asks Hermes which of this Bot's messages to other Bots are still unanswered. A gateway
    /// without the method (Hermes before 0.23.3, or the dashboard) leaves it unknown, and the
    /// chat goes on guessing from its history (`BotAsk.waiting`).
    public func loadBotDeliveries() async {
        let sent = Set(
            state.items.compactMap { item -> String? in
                if case .botAsk(let ask) = item.content { return ask.id }
                return nil
            })
        guard let channel = channel(),
            let result = try? await channel.call("bot_delivery.list", params: ["profile": .string(contactID)]),
            case .array(let rows) = result["deliveries"]
        else { return }
        botDeliveries = rows.compactMap(BotDelivery.init)
        botDeliveriesChecked = sent
    }

    /// The messages to other Bots in this chat still waiting for an answer.
    public var waitingAsks: Set<String> {
        BotAsk.waiting(in: state.items, deliveries: botDeliveries, checked: botDeliveriesChecked)
    }
}
