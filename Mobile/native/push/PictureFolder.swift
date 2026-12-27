import Foundation
import Security

// The Bot's picture for its notifications. The real app leaves it in an App Group, which can only be
// made by hand at Apple, so the trial's app leaves it in the Keychain group both share
// (`RealPush.swift`), and this lays it out as the real folder is. `NotificationService.swift`, which is
// copied as it is, asks `FileManager` for the group's folder and gets this one: a module's own method
// comes before an imported one with the same name.

private struct KeptPicture: Decodable {
  let gateway: String
  let bot: String
  let png: Data
}

extension FileManager {
  func containerURL(forSecurityApplicationGroupIdentifier groupIdentifier: String) -> URL? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "Usual Bot push relay",
      kSecAttrAccount as String: "picture", kSecAttrAccessGroup as String: groupIdentifier, kSecReturnData as String: true,
    ]
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data,
      let kept = try? JSONDecoder().decode(KeptPicture.self, from: data)
    else { return nil }
    let root = temporaryDirectory.appending(path: "Shared", directoryHint: .isDirectory)
    let pictures = root.appending(path: "Glance/Pictures", directoryHint: .isDirectory)
    do {
      try createDirectory(at: pictures, withIntermediateDirectories: true)
      try Data(kept.gateway.utf8).write(to: pictures.appending(path: "gateway"))
      for dark in [false, true] {
        try kept.png.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: kept.bot, dark: dark)))
      }
      return root
    } catch { return nil }
  }
}
