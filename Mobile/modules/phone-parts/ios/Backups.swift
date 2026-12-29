import Foundation

/// What you haven't sent, the log and the crash reports stay on this phone: iOS copies what's in `Documents`
/// to iCloud or a Mac unless its folder says not to. Said at each start, and what's put in later is left out too.
enum Backups {
  private static let folders = ["Kept", "Log", "Crash Reports"]

  static func leaveOut() {
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    for name in folders {
      var folder = URL.documentsDirectory.appending(path: name, directoryHint: .isDirectory)
      try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try? folder.setResourceValues(values)
    }
  }
}
