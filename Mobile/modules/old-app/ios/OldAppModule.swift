import ExpoModulesCore
import Security

/// Where today's Usual Bot keeps its sign-ins, drafts and settings (HermesKit's `KeychainTokenStore`,
/// `Drafts` and `GatewayList`), so the app that takes its place can bring them over. In this trial the
/// places are the trial's own and hold only what the rehearsal put there: iOS lets no app into another's.
public final class OldAppModule: Module {
  private static let service = "Usual Bot gateway sign-in"
  private static let drafts = URL.applicationSupportDirectory.appending(path: "UsualBot/Drafts", directoryHint: .isDirectory)

  struct Unreadable: Error, CustomStringConvertible {
    let description: String
  }

  public func definition() -> ModuleDefinition {
    Name("OldApp")

    // JSON: `{defaults, drafts, signIns}`. Throws rather than answer half: what it doesn't mention is lost for good.
    AsyncFunction("read") { () throws -> String in
      var defaults: [String: Any] = [:]
      for (key, value) in UserDefaults.standard.persistentDomain(forName: Bundle.main.bundleIdentifier ?? "") ?? [:] {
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
      let all: [String: Any] = ["defaults": defaults, "drafts": files, "signIns": try Self.signIns()]
      return String(decoding: try JSONSerialization.data(withJSONObject: all), as: UTF8.self)
    }

    // The rehearsal's: made-up things, in the same places.
    AsyncFunction("put") { (json: String) throws in
      guard let all = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { return }
      for (key, value) in all["defaults"] as? [String: Any] ?? [:] {
        // As the app keeps them: the lists are data, the rest plain.
        let isList = key == "gateways" || key.hasPrefix("chatSnoozes-")
        UserDefaults.standard.set(isList ? Data((value as? String ?? "").utf8) : value, forKey: key)
      }
      try FileManager.default.createDirectory(at: Self.drafts, withIntermediateDirectories: true)
      for (name, text) in all["drafts"] as? [String: String] ?? [:] {
        try Data(text.utf8).write(to: Self.drafts.appending(path: name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      }
      for (address, tokens) in all["signIns"] as? [String: String] ?? [:] {
        var item = Self.query
        item[kSecAttrAccount as String] = address
        item[kSecValueData as String] = Data(tokens.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw Unreadable(description: "The Keychain didn’t take a sign-in (\(status)).") }
      }
    }

    AsyncFunction("clear") { (keys: [String]) in
      for key in keys { UserDefaults.standard.removeObject(forKey: key) }
      try? FileManager.default.removeItem(at: Self.drafts)
      SecItemDelete(Self.query as CFDictionary)
    }
  }

  private static var query: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] }

  /// Each gateway's, by its address.
  private static func signIns() throws -> [String: String] {
    var query = query
    query[kSecMatchLimit as String] = kSecMatchLimitAll
    query[kSecReturnAttributes as String] = true
    query[kSecReturnData as String] = true
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound { return [:] }
    guard status == errSecSuccess, let items = found as? [[String: Any]] else {
      throw Unreadable(description: status == errSecInteractionNotAllowed ? "The iPhone hasn’t been unlocked since it started." : "The Keychain didn’t answer (\(status)).")
    }
    return items.reduce(into: [:]) { byAddress, item in
      if let address = item[kSecAttrAccount as String] as? String, let data = item[kSecValueData as String] as? Data {
        byAddress[address] = String(decoding: data, as: UTF8.self)
      }
    }
  }
}
