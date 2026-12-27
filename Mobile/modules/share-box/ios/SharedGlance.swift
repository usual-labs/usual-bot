import Foundation

// Who waits on you and who works, as the app last saw it, for the widgets. In both targets, as
// `SharedBox.swift` is, so nothing here may use Expo. It has the names the Usual Bot app's own widget
// asks for, whose file the plugin copies.

/// It names Bots and says what they wait for, as a notification would, but holds no message text and
/// no command.
public struct Glance: Codable, Equatable, Sendable {
  public struct Chat: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    /// `#RRGGBB`.
    public let tint: String
    public let isRoom: Bool
    public let status: String
    /// How many things it waits on you for; 0 while working.
    public let count: Int

    public init(id: String, name: String, tint: String, isRoom: Bool, status: String, count: Int = 0) {
      self.id = id
      self.name = name
      self.tint = tint
      self.isRoom = isRoom
      self.status = status
      self.count = count
    }
  }

  public var isSignedIn: Bool
  public var isOnline: Bool
  public var waiting: [Chat]
  public var working: [Chat]
  public var updated: Date

  public init(isSignedIn: Bool, isOnline: Bool, waiting: [Chat] = [], working: [Chat] = [], updated: Date = .now) {
    self.isSignedIn = isSignedIn
    self.isOnline = isOnline
    self.waiting = waiting
    self.working = working
    self.updated = updated
  }

  public var waitingCount: Int { waiting.reduce(0) { $0 + max($1.count, 1) } }
  /// What a widget too small for rows opens while anything waits.
  public var openLink: URL? { waitingCount > 0 ? URL(string: "usualbottrial://waiting") : nil }

  public static func link(to id: String) -> URL? {
    var parts = URLComponents()
    parts.scheme = "usualbottrial"
    parts.host = "chat"
    parts.path = "/" + id
    return parts.url
  }

  public func sameContent(as other: Glance?) -> Bool {
    guard var other else { return false }
    other.updated = updated
    return self == other
  }
}

public struct GlanceStore: Sendable {
  private static let account = "glance"

  /// The Usual Bot app keeps it in its App Group; here it's the Keychain group.
  public static func appGroup() -> GlanceStore? { GlanceStore() }

  public init() {}

  public func read() -> Glance? {
    SharedKeychain.read(Self.account).flatMap { try? JSONDecoder().decode(Glance.self, from: $0) }
  }

  public func write(_ glance: Glance) -> Bool {
    (try? JSONEncoder().encode(glance)).map { SharedKeychain.write(Self.account, $0) } ?? false
  }

  private static func account(_ id: String, dark: Bool) -> String { "glance.picture.\(dark ? "dark" : "light").\(id)" }

  public func picture(for id: String, dark: Bool) -> Data? { SharedKeychain.read(Self.account(id, dark: dark)) }

  /// Only when it's another one than before.
  public func writePicture(_ png: Data, for id: String, dark: Bool) -> Bool {
    picture(for: id, dark: dark) != png && SharedKeychain.write(Self.account(id, dark: dark), png)
  }

  public func keepPictures(of ids: Set<String>) {
    let kept = Set(ids.flatMap { [Self.account($0, dark: false), Self.account($0, dark: true)] })
    for account in SharedKeychain.accounts() where account.hasPrefix("glance.picture.") && !kept.contains(account) {
      SharedKeychain.delete(account)
    }
  }
}
