import Foundation

// What the app and its share sheet have in common, in their App Group's folder. In both targets, so
// nothing here may use Expo (`plugins/native.js` adds it to the extension).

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

    public init(name: String) { self.name = name }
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
  private static var file: URL? { SharedFolder.root?.appending(path: "Shared/bots.json") }

  public static func read() -> [SharedBot] {
    file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([SharedBot].self, from: $0) } ?? []
  }

  /// `false` when they're the same as before.
  public static func write(_ bots: [SharedBot]) -> Bool {
    guard let file, bots != read(), let data = try? JSONEncoder().encode(bots) else { return false }
    return (try? SharedFolder.write(data, to: file)) != nil
  }
}

/// Each in a folder of its own: its files, then `item.json`, so one that's half written isn't there yet.
public enum SharedItems {
  private static var folder: URL? { SharedFolder.root?.appending(path: "Shared/Items", directoryHint: .isDirectory) }
  private static func place(_ index: Int, in folder: URL) -> URL { folder.appending(path: "file-\(index)") }

  /// Moves `files` in. Nothing is left behind when it can't take them all.
  public static func put(_ item: SharedItem, files: [URL]) throws {
    guard let folder = folder?.appending(path: item.id, directoryHint: .isDirectory) else { throw CocoaError(.fileWriteNoPermission) }
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      for (index, file) in files.enumerated() {
        try FileManager.default.moveItem(at: file, to: place(index, in: folder))
        try? FileManager.default.setAttributes(
          [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: place(index, in: folder).path)
      }
      try SharedFolder.write(JSONEncoder().encode(item), to: folder.appending(path: "item.json"))
    } catch {
      try? FileManager.default.removeItem(at: folder)
      throw error
    }
  }

  public static func all() -> [SharedItem] {
    guard let folder, let folders = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return [] }
    return folders.compactMap { try? JSONDecoder().decode(SharedItem.self, from: Data(contentsOf: $0.appending(path: "item.json"))) }
      .sorted { $0.sent < $1.sent }
  }

  /// Hands a file over: it's gone from here.
  public static func move(_ index: Int, of item: SharedItem, to file: URL) throws {
    guard let folder else { return }
    try FileManager.default.moveItem(at: place(index, in: folder.appending(path: item.id)), to: file)
  }

  public static func drop(_ item: SharedItem) {
    if let folder { try? FileManager.default.removeItem(at: folder.appending(path: item.id)) }
  }
}

public enum SharedFolder {
  /// The App Group's, which every target's Info.plist names.
  public static let root: URL? = (Bundle.main.object(forInfoDictionaryKey: "UsualShareGroup") as? String)
    .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }

  /// Whole or not at all, readable once the phone has been unlocked since it started, and in no backup.
  public static func write(_ data: Data, to file: URL) throws {
    var folder = file.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? folder.setResourceValues(values)
    try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
}
