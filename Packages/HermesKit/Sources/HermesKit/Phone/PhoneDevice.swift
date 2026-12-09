import Foundation
import Security

/// What answers a Bot's phone requests: the iPhone's own Calendar, Reminders, Contacts and
/// location (`NativePhone`), or a stand-in in the demo and tests.
@MainActor
public protocol PhoneDevice: AnyObject {
    func permission(_ kind: PhoneKind) -> PhonePermission
    /// Asks iOS, the first time only; later it answers what you chose then.
    func ask(_ kind: PhoneKind) async -> PhonePermission
    /// Every calendar on the phone, once Calendars is allowed.
    func calendars() -> [PhoneCalendar]
    /// Runs one request. `PhoneAccess` has already checked it's shared with the Bot; `scope` says
    /// which calendars and contact details are. `inForeground`: the app is open, which location
    /// needs.
    func run(_ request: PhoneRequest, scope: PhoneScope, inForeground: Bool) async -> PhoneResult
}

/// This phone as Hermes Mobile knows it on one gateway: an ID and the pairing token the plugin
/// keeps hashed. Made here, kept in the Keychain, and sent only to that gateway.
public struct PhoneCredentials: Codable, Equatable, Sendable {
    public let id: String
    public let token: String

    public init(id: String, token: String) {
        self.id = id
        self.token = token
    }

    /// A new ID and a 64-character token (the plugin takes 32 to 128).
    static func make() -> PhoneCredentials {
        var bytes = [UInt8](repeating: 0, count: 48)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let token = Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        return PhoneCredentials(id: "usual-" + UUID().uuidString.lowercased(), token: token)
    }
}

/// The Keychain item per gateway, this device only.
enum PhoneKeychain {
    private static func query(for gateway: GatewayAddress) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot phone access",
            kSecAttrAccount as String: gateway.baseURL.absoluteString,
            kSecUseDataProtectionKeychain as String: true,
        ]
    }

    /// The gateway's credentials, made and saved the first time. Nil when the Keychain can't keep
    /// them: a token that isn't kept would leave the gateway with a device nothing can answer for.
    static func credentials(for gateway: GatewayAddress) -> PhoneCredentials? {
        var lookup = query(for: gateway)
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        if SecItemCopyMatching(lookup as CFDictionary, &result) == errSecSuccess, let data = result as? Data,
            let saved = try? JSONDecoder().decode(PhoneCredentials.self, from: data)
        {
            return saved
        }
        let made = PhoneCredentials.make()
        guard let data = try? JSONEncoder().encode(made) else { return nil }
        var item = query(for: gateway)
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess ? made : nil
    }

    static func delete(for gateway: GatewayAddress) {
        SecItemDelete(query(for: gateway) as CFDictionary)
    }
}
