import ExpoModulesCore
import Intents
import Security

/// What the SwiftUI app kept on this phone, for `src/moving` to bring over: this app has its bundle ID, so
/// iOS gives it the same folders, settings and Keychain. It can go once nobody comes from there any more.
public final class OldAppModule: Module {
  /// By gateway address: the sign-in, and what Hermes Mobile knows the phone by.
  private static let signIns = "Usual Bot gateway sign-in"
  private static let phones = "Usual Bot phone access"
  private static let folder = URL.applicationSupportDirectory.appending(path: "UsualBot", directoryHint: .isDirectory)
  private static let drafts = folder.appending(path: "Drafts", directoryHint: .isDirectory)
  /// Settings that only it reads. Those with a gateway's address in their name go too.
  private static let settings = ["gateways", "gatewayAddress", "selectedContact", "pushToTalkRecipient", "builtInTailscale"]

  struct Unreadable: Error, CustomStringConvertible {
    let description: String
  }

  public func definition() -> ModuleDefinition {
    Name("OldApp")

    Function("state") { () -> String in
      if Self.isLocked { return "locked" }
      return Self.defaults.keys.contains { $0 == "gateways" || $0 == "gatewayAddress" } ? "some" : "none"
    }

    // JSON: `{defaults, drafts, signIns, phones}`. Throws rather than answer half: what it doesn't mention is lost for good.
    AsyncFunction("read") { () throws -> String in
      if Self.isLocked { throw Unreadable(description: "The iPhone hasn’t been unlocked since it started.") }
      var defaults: [String: Any] = [:]
      for (key, value) in Self.defaults {
        // A list is JSON inside data.
        let plain = (value as? Data).map { String(data: $0, encoding: .utf8) ?? "" } ?? value
        if JSONSerialization.isValidJSONObject([plain]) { defaults[key] = plain }
      }
      var files: [String: String] = [:]
      if FileManager.default.fileExists(atPath: Self.drafts.path) {
        for file in try FileManager.default.contentsOfDirectory(at: Self.drafts, includingPropertiesForKeys: nil) {
          files[file.lastPathComponent] = String(decoding: try Data(contentsOf: file), as: UTF8.self)
        }
      }
      let all: [String: Any] = [
        "defaults": defaults, "drafts": files, "signIns": try Self.kept(Self.signIns), "phones": try Self.kept(Self.phones),
      ]
      return String(decoding: try JSONSerialization.data(withJSONObject: all), as: UTF8.self)
    }

    AsyncFunction("clear") { () async throws in
      for place in [Self.folder, .cachesDirectory.appending(path: "UsualBot"), Self.group?.appending(path: "Share")].compactMap({ $0 })
      where FileManager.default.fileExists(atPath: place.path) {
        try FileManager.default.removeItem(at: place)
      }
      for service in [Self.signIns, Self.phones] { SecItemDelete(Self.query(service) as CFDictionary) }
      // The share sheet's suggestions, which name its chats another way.
      try? await INInteraction.deleteAll()
      // Last: they say there's something to clear.
      for key in Self.defaults.keys where Self.settings.contains(key) || key.contains("://") {
        UserDefaults.standard.removeObject(forKey: key)
      }
    }
  }

  private static var defaults: [String: Any] {
    UserDefaults.standard.persistentDomain(forName: Bundle.main.bundleIdentifier ?? "") ?? [:]
  }

  private static var group: URL? {
    (Bundle.main.object(forInfoDictionaryKey: "UsualShareGroup") as? String)
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
  }

  /// The settings' own file is there and can't be opened: `UserDefaults` then says there are none.
  private static var isLocked: Bool {
    let file = URL.libraryDirectory.appending(path: "Preferences/\(Bundle.main.bundleIdentifier ?? "").plist")
    guard FileManager.default.fileExists(atPath: file.path) else { return false }
    guard let handle = try? FileHandle(forReadingFrom: file) else { return true }
    defer { try? handle.close() }
    return (try? handle.read(upToCount: 1)) == nil
  }

  private static func query(_ service: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
  }

  /// Each gateway's, by its address.
  private static func kept(_ service: String) throws -> [String: String] {
    var query = query(service)
    query[kSecMatchLimit as String] = kSecMatchLimitAll
    query[kSecReturnAttributes as String] = true
    query[kSecReturnData as String] = true
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound { return [:] }
    guard status == errSecSuccess, let items = found as? [[String: Any]] else {
      throw Unreadable(description: "The Keychain didn’t answer (\(status)).")
    }
    // One that couldn't leave the app's own group for the one it shared with the share sheet is the older of the two.
    let shared = { (item: [String: Any]) in (item[kSecAttrAccessGroup as String] as? String)?.hasPrefix("group.") == true }
    return (items.filter { !shared($0) } + items.filter(shared)).reduce(into: [:]) { byAddress, item in
      if let address = item[kSecAttrAccount as String] as? String, let data = item[kSecValueData as String] as? Data {
        byAddress[address] = String(decoding: data, as: UTF8.self)
      }
    }
  }
}
