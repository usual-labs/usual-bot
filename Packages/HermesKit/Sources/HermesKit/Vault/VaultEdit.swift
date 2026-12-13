import Foundation

/// Changes to a saved item on their way to `vault.update` (Hermes 1.0), holding only what differs
/// from the item. The app never has a stored secret to compare, so a secret field left empty is
/// left out and Hermes keeps the saved value. Doesn't print its values.
public struct VaultEdit: Sendable, CustomStringConvertible {
    public let id: String
    let label: String?
    let origin: String?
    let secret: [String: String]
    private let isValid: Bool

    public var description: String { "VaultEdit(\(id))" }

    /// `draft` is the edit form as it stands, built the way a new item's form is.
    public init(item: VaultItem, draft: VaultDraft) {
        id = item.id
        label = draft.label == item.label ? nil : draft.label
        var secret = draft.secret
        if draft.kind == .login {
            let origin = draft.origin ?? ""
            self.origin = origin == (item.origin ?? "") ? nil : origin
            if secret["identifier"] == item.identifier { secret["identifier"] = nil }
            // The form starts on Email when the item doesn't say.
            let savedType = item.identifierType ?? VaultDraft.IdentifierType.email.rawValue
            if secret["identifier_type"] == savedType { secret["identifier_type"] = nil }
            isValid = !draft.label.isEmpty && draft.hasOrigin && draft.secret["identifier"] != nil
        } else {
            origin = nil
            isValid = !draft.label.isEmpty
        }
        self.secret = secret
    }

    /// Something changed, and nothing Hermes would refuse.
    public var isComplete: Bool { isValid && (label != nil || origin != nil || !secret.isEmpty) }

    /// Sends a secret, not only a name, site or username, so a plain `http` gateway needs your say-so.
    public var carriesSecret: Bool {
        secret.keys.contains { $0 != "identifier" && $0 != "identifier_type" }
    }

    /// The values to keep out of any error text.
    var secretValues: [String] {
        secret.filter { $0.key != "identifier_type" }.map(\.value)
    }

    var params: [String: JSONValue] {
        var params: [String: JSONValue] = ["id": .string(id)]
        if let label { params["label"] = .string(label) }
        if let origin { params["origin"] = .string(origin) }
        if !secret.isEmpty { params["secret"] = .object(secret.mapValues(JSONValue.string)) }
        return params
    }

    /// `item` as `vault.list` would show it after this edit. The demo's stand-in for a reload.
    func applied(to item: VaultItem) -> VaultItem {
        VaultItem(
            id: item.id, kind: item.kind, label: label ?? item.label, origin: origin ?? item.origin,
            createdAt: item.createdAt, identifier: secret["identifier"] ?? item.identifier,
            identifierType: secret["identifier_type"] ?? item.identifierType,
            hasOtp: secret["otp_secret"] != nil ? true : item.hasOtp, backend: item.backend)
    }
}
