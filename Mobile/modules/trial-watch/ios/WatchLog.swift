import Foundation

/// The trials' log: one text file for each launch, in `Documents/Log`, a line at a time as things
/// happen. Swift writes it, so it goes on when the app's JavaScript is stuck, and what was written
/// is there after a crash. The other modules' Swift says things to it with a notification, `UsualWatch`,
/// so they don't depend on it.
final class WatchLog: @unchecked Sendable {
  static let shared = WatchLog()
  static let said = Notification.Name("UsualWatch")
  static let folder = URL.documentsDirectory.appending(path: "Log", directoryHint: .isDirectory)
  private static let filesKept = 40

  /// Hears each line this side wrote, for the trials' own summary in JavaScript.
  var heard: ((_ event: String, _ fields: [String: Any], _ at: Double) -> Void)?
  let file: URL
  private let queue = DispatchQueue(label: "usualbot.watch.log", qos: .utility)
  private var descriptor: Int32 = -1
  private let stamp: DateFormatter

  private init() {
    stamp = DateFormatter()
    stamp.locale = Locale(identifier: "en_US_POSIX")
    stamp.dateFormat = "yyyy-MM-dd-HHmmss"
    file = Self.folder.appending(path: "\(stamp.string(from: Date())).log")
    stamp.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS"
    let manager = FileManager.default
    try? manager.createDirectory(at: Self.folder, withIntermediateDirectories: true)
    // Readable while the phone is locked, which is when a call's log is written.
    manager.createFile(
      atPath: file.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    descriptor = open(file.path, O_WRONLY | O_APPEND)
    queue.async { Self.dropOld() }
    NotificationCenter.default.addObserver(forName: Self.said, object: nil, queue: nil) { [weak self] note in
      guard let event = note.userInfo?["event"] as? String else { return }
      self?.note(event, note.userInfo?["fields"] as? [String: Any] ?? [:])
    }
  }

  /// A line from Swift.
  func note(_ event: String, _ fields: [String: Any] = [:]) {
    let at = Date()
    write(Self.line(event, fields), at: at)
    heard?(event, fields, at.timeIntervalSince1970 * 1000)
  }

  /// A line made already, by JavaScript.
  func write(_ text: String, at: Date) {
    queue.async { [self] in
      guard descriptor >= 0 else { return }
      let line = "\(stamp.string(from: at)) \(text)\n"
      _ = line.withCString { Darwin.write(descriptor, $0, strlen($0)) }
    }
  }

  /// Waits until what was said so far is in the file.
  func settle() {
    queue.sync { if descriptor >= 0 { fsync(descriptor) } }
  }

  /// As `lineText` in `Web/src/model/watch/watch.ts` writes it.
  static func line(_ event: String, _ fields: [String: Any]) -> String {
    let parts = fields.sorted { $0.key < $1.key }.map { key, value -> String in
      switch value {
      case let flag as Bool where CFGetTypeID(flag as CFTypeRef) == CFBooleanGetTypeID(): return "\(key)=\(flag ? 1 : 0)"
      case let number as Int: return "\(key)=\(number)"
      case let number as Double: return "\(key)=\(number.rounded() == number ? String(Int(number)) : String(format: "%.1f", number))"
      default:
        let words = String(describing: value).replacingOccurrences(of: "\"", with: " ").replacingOccurrences(of: "\n", with: " ")
        return words.contains(" ") ? "\(key)=\"\(words.prefix(200))\"" : "\(key)=\(words.prefix(200))"
      }
    }
    return ([event] + parts).joined(separator: " ")
  }

  static func files() -> [URL] {
    let all = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
    return all.sorted { $0.lastPathComponent > $1.lastPathComponent }
  }

  private static func dropOld() {
    for old in files().dropFirst(filesKept) { try? FileManager.default.removeItem(at: old) }
  }
}
