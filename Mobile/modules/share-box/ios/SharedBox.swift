import Foundation
import Security

// What the app and its share sheet have in common, in a Keychain group: an App Group would need its own
// App ID. In both targets, so nothing here may use Expo (`plugins/native.js` adds it to the extension).

public struct SharedBot: Codable, Hashable, Sendable {
  public let gateway: String
  public let gatewayName: String
  public let id: String
  public let name: String
  public let isRoom: Bool
}

/// Something shared to a Bot, waiting for the app to send it.
public struct SharedItem: Codable, Sendable {
  public struct File: Codable, Sendable {
    public let name: String
    public let bytes: Int

    public init(name: String, bytes: Int) {
      self.name = name
      self.bytes = bytes
    }
  }

  public let id: String
  public let gateway: String
  public let chat: String
  public let name: String
  public let text: String
  public let files: [File]
  /// Milliseconds since 1970: the sheet opened, and Send was tapped.
  public let opened: Double
  public let sent: Double
  /// What the share sheet's process used, whose limit is about 120.
  public let memoryMB: Int

  public init(
    id: String, gateway: String, chat: String, name: String, text: String, files: [File], opened: Double, sent: Double,
    memoryMB: Int
  ) {
    self.id = id
    self.gateway = gateway
    self.chat = chat
    self.name = name
    self.text = text
    self.files = files
    self.opened = opened
    self.sent = sent
    self.memoryMB = memoryMB
  }
}

/// The Bots to offer in the share sheet and to Siri, as the app last knew them.
public enum SharedBots {
  public static func read() -> [SharedBot] {
    SharedKeychain.read("bots").flatMap { try? JSONDecoder().decode([SharedBot].self, from: $0) } ?? []
  }

  /// `false` when they're the same as before.
  public static func write(_ bots: [SharedBot]) -> Bool {
    guard bots != read(), let data = try? JSONEncoder().encode(bots) else { return false }
    return SharedKeychain.write("bots", data)
  }
}

public enum SharedItems {
  /// `false` when the Keychain wouldn't take it all; nothing is left behind then.
  public static func put(_ item: SharedItem, files: [Data]) -> Bool {
    for (index, data) in files.enumerated() where !SharedKeychain.write("file.\(item.id).\(index)", data) {
      drop(item)
      return false
    }
    guard let data = try? JSONEncoder().encode(item), SharedKeychain.write("item.\(item.id)", data) else {
      drop(item)
      return false
    }
    return true
  }

  public static func all() -> [SharedItem] {
    SharedKeychain.accounts().filter { $0.hasPrefix("item.") }
      .compactMap { SharedKeychain.read($0).flatMap { try? JSONDecoder().decode(SharedItem.self, from: $0) } }
      .sorted { $0.sent < $1.sent }
  }

  public static func file(_ index: Int, of item: SharedItem) -> Data? { SharedKeychain.read("file.\(item.id).\(index)") }

  public static func drop(_ item: SharedItem) {
    for index in item.files.indices { SharedKeychain.delete("file.\(item.id).\(index)") }
    SharedKeychain.delete("item.\(item.id)")
  }
}

public enum SharedKeychain {
  private static let service = "Usual Bot Trial share"

  /// The team's, which only the signature knows: read off an item of this process's own.
  private static let group: String? = {
    let probe: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "Usual Bot Trial team", kSecAttrAccount as String: "team",
    ]
    var found: CFTypeRef?
    var query = probe
    query[kSecReturnAttributes as String] = true
    var status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound {
      query[kSecValueData as String] = Data()
      query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      status = SecItemAdd(query as CFDictionary, &found)
    }
    guard status == errSecSuccess, let own = (found as? [String: Any])?[kSecAttrAccessGroup as String] as? String,
      let team = own.split(separator: ".").first
    else { return nil }
    return "\(team).labs.usual.UsualBot.trial.shared"
  }()

  private static func query(_ account: String?) -> [String: Any]? {
    guard let group else { return nil }
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccessGroup as String: group,
    ]
    if let account { query[kSecAttrAccount as String] = account }
    return query
  }

  static func read(_ account: String) -> Data? {
    guard var query = query(account) else { return nil }
    query[kSecReturnData as String] = true
    var found: CFTypeRef?
    return SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
  }

  static func write(_ account: String, _ data: Data) -> Bool {
    guard var query = query(account) else { return false }
    SecItemDelete(query as CFDictionary)
    query[kSecValueData as String] = data
    query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
  }

  static func delete(_ account: String) {
    if let query = query(account) { SecItemDelete(query as CFDictionary) }
  }

  static func accounts() -> [String] {
    guard var query = query(nil) else { return [] }
    query[kSecReturnAttributes as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitAll
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess else { return [] }
    return (found as? [[String: Any]] ?? []).compactMap { $0[kSecAttrAccount as String] as? String }
  }
}
