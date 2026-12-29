import Foundation

// Who waits on you and who works, as the app last saw it, for the widgets. In both targets, as
// `SharedBox.swift` is, so nothing here may use Expo.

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
  public var openLink: URL? { waitingCount > 0 ? URL(string: "usualbot://waiting") : nil }

  public static func link(to id: String) -> URL? {
    var parts = URLComponents()
    parts.scheme = "usualbot"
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

/// The App Group's `Glance` folder: `glance.json`, and the Bots' pictures as the app draws them, for the
/// widgets and for the notification extension (`NotificationPictures.swift` has the same names).
public struct GlanceStore: Sendable {
  private let folder: URL
  private var file: URL { folder.appending(path: "glance.json") }
  private var pictures: URL { folder.appending(path: "Pictures", directoryHint: .isDirectory) }

  /// `nil` in a copy whose signature has no App Group.
  public static func appGroup() -> GlanceStore? {
    SharedFolder.root.map { GlanceStore(folder: $0.appending(path: "Glance", directoryHint: .isDirectory)) }
  }

  public func read() -> Glance? {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    return (try? Data(contentsOf: file)).flatMap { try? decoder.decode(Glance.self, from: $0) }
  }

  public func write(_ glance: Glance) -> Bool {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .iso8601
    return (try? encoder.encode(glance)).map { (try? SharedFolder.write($0, to: file)) != nil } ?? false
  }

  private func pictureFile(_ id: String, dark: Bool) -> URL {
    let name = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "bot"
    return pictures.appending(path: "\(name)-\(dark ? "dark" : "light").png")
  }

  public func picture(for id: String, dark: Bool) -> Data? { try? Data(contentsOf: pictureFile(id, dark: dark)) }

  /// Only when it's another one than before.
  public func writePicture(_ png: Data, for id: String, dark: Bool) -> Bool {
    picture(for: id, dark: dark) != png && (try? SharedFolder.write(png, to: pictureFile(id, dark: dark))) != nil
  }

  /// Whose Bots these are, and which look a notification's picture has: the extension can't ask the app.
  public func describePictures(gateway: String, dark: Bool) {
    for (name, text) in [("gateway", gateway), ("appearance", dark ? "dark" : "light")] {
      let file = pictures.appending(path: name)
      if (try? String(contentsOf: file, encoding: .utf8)) != text { try? SharedFolder.write(Data(text.utf8), to: file) }
    }
  }

  public func keepPictures(of ids: Set<String>) {
    let kept = Set(ids.flatMap { [pictureFile($0, dark: false).lastPathComponent, pictureFile($0, dark: true).lastPathComponent] })
      .union(["gateway", "appearance"])
    for file in (try? FileManager.default.contentsOfDirectory(at: pictures, includingPropertiesForKeys: nil)) ?? []
    where !kept.contains(file.lastPathComponent) {
      try? FileManager.default.removeItem(at: file)
    }
  }
}
