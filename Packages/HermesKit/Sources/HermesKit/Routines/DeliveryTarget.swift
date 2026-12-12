import Foundation

/// A messaging app a routine's results can go to, from `/api/cron/delivery-targets`. Hermes lists
/// the platforms the gateway has connected, each Bot's chat, and "local"; the editor offers the
/// platforms from here, and its own choices for the rest.
public struct DeliveryTarget: Identifiable, Equatable, Sendable {
    /// What `deliver` takes: `telegram`, `discord`.
    public let id: String
    public let name: String
    /// Whether the platform has a home channel to send to. Without one, Hermes has nowhere to post.
    public let hasHome: Bool

    public init(id: String, name: String, hasHome: Bool = true) {
        self.id = id
        self.name = name
        self.hasHome = hasHome
    }

    /// The messaging apps in the route's answer: not "local" or a Bot's chat, which the editor
    /// offers as its own choices, and not another Bot's chat.
    static func apps(_ answer: JSONValue) -> [DeliveryTarget] {
        guard case .array(let rows) = answer["targets"] else { return [] }
        return rows.compactMap { row in
            guard let id = row["id"]?.stringValue?.nonBlank, id != "local", !id.lowercased().hasPrefix("bot-chat"),
                id.lowercased() != "inbox"
            else { return nil }
            return DeliveryTarget(
                id: id, name: row["name"]?.stringValue?.nonBlank ?? id,
                hasHome: row["home_target_set"]?.boolValue ?? true)
        }
    }
}

extension RoutineList {
    /// Reads the messaging apps the editor offers, once. A gateway without the route offers none.
    public func loadDeliveryTargets() async {
        guard !deliveryTargetsSettled else { return }
        do {
            deliveryTargets = try await backend.deliveryTargets()
            deliveryTargetsSettled = true
        } catch GatewayError.http(status: 404, _), GatewayError.http(status: 405, _) {
            deliveryTargetsSettled = true
        } catch {
            // Asked again the next time the editor opens.
        }
    }
}
