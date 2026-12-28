import Foundation

/// The log while you record diagnostics: one text file for each launch, in `Documents/Log`, a line at a
/// time as things happen. Swift writes it, so it goes on when the app's JavaScript is stuck, and what was written
/// is there after a crash. The other modules' Swift says things to it with a notification, `UsualWatch`,
/// so they don't depend on it.
final class WatchLog: @unchecked Sendable {
  static let shared = WatchLog()
  static let said = Notification.Name("UsualWatch")
  static let folder = URL.documentsDirectory.appending(path: "Log", directoryHint: .isDirectory)
  private static let keptDays = 7.0
  private static let keptBytes = 200_000_000
  /// The SwiftUI app kept its switch under this name too.
  private static let recordsKey = "diagnostics.record"

  /// Hears each line this side wrote, for JavaScript, which looks for iOS's crash reports then.
  var heard: ((_ event: String, _ fields: [String: Any], _ at: Double) -> Void)?
  private(set) var file: URL
  private let queue = DispatchQueue(label: "usualbot.watch.log", qos: .utility)
  private var descriptor: Int32 = -1
  private let stamp: DateFormatter

  private init() {
    stamp = DateFormatter()
    stamp.locale = Locale(identifier: "en_US_POSIX")
    stamp.dateFormat = "yyyy-MM-dd-HHmmss"
    file = Self.folder.appending(path: "\(stamp.string(from: Date())).log")
    stamp.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS"
    if records { start() }
    queue.async { Self.dropOld() }
    NotificationCenter.default.addObserver(forName: Self.said, object: nil, queue: nil) { [weak self] note in
      guard let event = note.userInfo?["event"] as? String else { return }
      self?.note(event, note.userInfo?["fields"] as? [String: Any] ?? [:])
    }
  }

  /// Settings › Diagnostics. Off until you turn it on.
  var records: Bool {
    get { UserDefaults.standard.bool(forKey: Self.recordsKey) }
    set {
      UserDefaults.standard.set(newValue, forKey: Self.recordsKey)
      queue.sync { newValue ? start() : stop() }
    }
  }

  private func start() {
    guard descriptor < 0 else { return }
    let manager = FileManager.default
    try? manager.createDirectory(at: Self.folder, withIntermediateDirectories: true)
    // Readable while the phone is locked, which is when a call's log is written.
    if !manager.fileExists(atPath: file.path) {
      manager.createFile(
        atPath: file.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    }
    descriptor = open(file.path, O_WRONLY | O_APPEND)
  }

  private func stop() {
    if descriptor >= 0 { close(descriptor) }
    descriptor = -1
  }

  /// Deletes what was written, and goes on in a new file if it records.
  func forget() {
    queue.sync {
      let records = descriptor >= 0
      stop()
      for file in Self.files() where file.pathExtension == "log" { try? FileManager.default.removeItem(at: file) }
      if records { start() }
    }
  }

  /// Everything in the folder as one zip, to share. The newest is kept.
  func zip() throws -> URL {
    settle()
    let folder = URL.temporaryDirectory.appending(path: "Diagnostics Exports", directoryHint: .isDirectory)
    try? FileManager.default.removeItem(at: folder)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let day = Date().formatted(.iso8601.year().month().day())
    let made = folder.appending(path: "Usual Bot diagnostics \(day).zip")
    var failure: (any Error)?
    var refused: NSError?
    // Reading a folder "for uploading" is iOS's own way to zip it.
    NSFileCoordinator().coordinate(readingItemAt: Self.folder, options: .forUploading, error: &refused) { zipped in
      do { try FileManager.default.copyItem(at: zipped, to: made) } catch { failure = error }
    }
    if let failure = failure ?? refused { throw failure }
    return made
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
    let oldest = Date(timeIntervalSinceNow: -keptDays * 86_400)
    var bytes = 0
    for file in files().dropFirst() {
      let values = try? file.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
      bytes += values?.fileSize ?? 0
      if bytes > keptBytes || values?.contentModificationDate ?? .now < oldest { try? FileManager.default.removeItem(at: file) }
    }
  }
}
