import CryptoKit
import ExpoModulesCore
import Security
import UserNotifications

/// Notifications through Apple. The gateway seals each one for this phone, a relay hands it on without
/// reading it, and the notification extension (the Usual Bot app's own, `plugins/native.js`) opens it
/// with the key kept here in the Keychain group both share.
@MainActor
final class RealPush {
  static let shared = RealPush()

  private var asking: [CheckedContinuation<String, any Error>] = []

  /// Which of Apple's services this copy may use, by the profile it was signed with. `nil` when it may use neither.
  nonisolated static let environment: String? = {
    guard let profile = try? Data(contentsOf: Bundle.main.bundleURL.appending(path: "embedded.mobileprovision")) else {
      return nil
    }
    guard let start = profile.range(of: Data("<?xml".utf8)),
      let end = profile.range(of: Data("</plist>".utf8), in: start.lowerBound..<profile.endIndex),
      let list = try? PropertyListSerialization.propertyList(from: profile[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
      let entitlements = list["Entitlements"] as? [String: Any], let named = entitlements["aps-environment"] as? String
    else { return nil }
    return named == "production" ? "production" : "sandbox"
  }()

  /// Apple's name for this install.
  func register() async throws -> String {
    try await withCheckedThrowingContinuation { continuation in
      asking.append(continuation)
      if asking.count == 1 { UIApplication.shared.registerForRemoteNotifications() }
    }
  }

  func registered(_ result: Result<String, any Error>) {
    let waiting = asking
    asking = []
    for continuation in waiting { continuation.resume(with: result) }
  }

  /// A push that came with the app closed or asleep. A Bot asking this phone for something starts the
  /// app's code, with no window; the rest is for the log.
  func woke(_ info: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
    let opened = (info["s"] as? String).flatMap(Self.open)
    let kind = opened?["kind"] as? String ?? info["kind"] as? String ?? "other"
    watchNote("push.woke", ["kind": kind, "opened": opened != nil])
    switch kind {
    case "phone":
      _ = try? await AppCode.shared.run("phone", ["gateway": opened?["gateway"] as? String ?? ""], within: 25)
      return .newData
    case "read", "settled":
      return await takeDown(opened ?? [:]) ? .newData : .noData
    default:
      return .noData
    }
  }

  /// Read on another device, or answered: its notification goes.
  private func takeDown(_ opened: [String: Any]) async -> Bool {
    let center = UNUserNotificationCenter.current()
    let (chat, prompt) = (opened["chat"] as? String, opened["prompt"] as? String)
    let ids = await center.deliveredNotifications().filter {
      let info = $0.request.content.userInfo
      return prompt.map { info["prompt"] as? String == $0 } ?? (chat != nil && info["contact"] as? String == chat)
    }.map(\.request.identifier)
    center.removeDeliveredNotifications(withIdentifiers: ids)
    return !ids.isEmpty
  }

  private static func open(_ sealed: String) -> [String: Any]? {
    guard let kept = PushKeychain.read("device"),
      let keys = try? JSONSerialization.jsonObject(with: Data(kept.utf8)) as? [String: Any],
      let key = (keys["sealKey"] as? String).flatMap({ Data(base64Encoded: $0) }), let data = Data(base64Encoded: sealed),
      let box = try? AES.GCM.SealedBox(combined: data), let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key))
    else { return nil }
    return try? JSONSerialization.jsonObject(with: plain) as? [String: Any]
  }
}

func watchNote(_ event: String, _ fields: [String: Any]) {
  NotificationCenter.default.post(name: Notification.Name("UsualWatch"), object: nil, userInfo: ["event": event, "fields": fields])
}

/// What the notification extension reads, under the names it knows: `device` (the keys), `gateways`
/// (their names) and `badge`.
enum PushKeychain {
  private static func query(_ account: String) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "Usual Bot push relay", kSecAttrAccount as String: account,
    ]
    if let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String, !group.isEmpty {
      query[kSecAttrAccessGroup as String] = group
    }
    return query
  }

  static func read(_ account: String) -> String? {
    var query = query(account)
    query[kSecReturnData as String] = true
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func write(_ account: String, _ text: String?) -> Bool {
    var query = query(account)
    SecItemDelete(query as CFDictionary)
    guard let text else { return true }
    query[kSecValueData as String] = Data(text.utf8)
    query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
  }
}

public final class RealPushSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    let token = deviceToken.map { String(format: "%02x", $0) }.joined()
    MainActor.assumeIsolated { RealPush.shared.registered(.success(token)) }
  }

  public func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
    MainActor.assumeIsolated { RealPush.shared.registered(.failure(error)) }
  }

  public func application(
    _ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    nonisolated(unsafe) let (info, done) = (userInfo, completionHandler)
    Task { @MainActor in done(await RealPush.shared.woke(info)) }
  }
}

/// What `push.ts` calls.
public final class RealPushModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RealPush")

    Function("environment") { () -> String? in RealPush.environment }

    AsyncFunction("register") { () async throws -> String in try await RealPush.shared.register() }

    AsyncFunction("kept") { (account: String) -> String? in PushKeychain.read(account) }

    AsyncFunction("keep") { (account: String, text: String?) -> Bool in PushKeychain.write(account, text) }

    // A Bot's picture for its notifications, in the App Group the extension reads. `false` without one.
    AsyncFunction("keepPicture") { (gateway: String, bot: String, picture: URL) throws -> Bool in
      guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualShareGroup") as? String, !group.isEmpty,
        let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
      else { return false }
      let folder = container.appending(path: "Glance/Pictures", directoryHint: .isDirectory)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try Data(gateway.utf8).write(to: folder.appending(path: "gateway"), options: .atomic)
      let data = try Data(contentsOf: picture)
      let name = bot.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "bot"
      for look in ["light", "dark"] { try data.write(to: folder.appending(path: "\(name)-\(look).png"), options: .atomic) }
      return true
    }
  }
}
