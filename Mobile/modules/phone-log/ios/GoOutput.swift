import Foundation

/// The built-in Tailscale is written in Go, whose runtime ends the app when something goes wrong
/// inside and writes why only to the standard error, which goes nowhere on an iPhone. So that goes to
/// a file, and the next launch notes the reason in the log and deletes it. The file can name your
/// devices, so it's beside the caches, never in the log's folder, and `GoCrash` takes from it only
/// words it knows. As the SwiftUI app does (`CrashReports.captureGoOutput`).
enum GoOutput {
  private static let file = URL.cachesDirectory.appending(path: "go-output")
  private static let most: off_t = 256 << 10
  private static let shownFrames = 12
  private static let lock = NSLock()
  nonisolated(unsafe) private static var before: Int32 = -1

  /// Before the first Tailscale node starts.
  static func start() {
    if WatchLog.shared.records, let text = try? Data(contentsOf: file), let crash = GoCrash.reduce(String(decoding: text, as: UTF8.self)) {
      WatchLog.shared.note("problem.tailscale_crash", ["kind": crash.kind, "words": crash.message ?? "unlisted", "frames": crash.goroutine.count])
      for (place, frame) in crash.goroutine.prefix(shownFrames).enumerated() {
        WatchLog.shared.note("tailscale_crash.frame", ["n": place, "at": frame])
      }
    }
    try? FileManager.default.removeItem(at: file)
    follow(WatchLog.shared.records)
  }

  /// Settings › Diagnostics. A standard error that is Xcode's console is left alone.
  static func follow(_ on: Bool) {
    lock.withLock {
      if on, before < 0, isatty(2) == 0 {
        let descriptor = open(file.path, O_WRONLY | O_CREAT | O_TRUNC | O_APPEND, 0o600)
        guard descriptor >= 0 else { return }
        before = dup(2)
        if before >= 0 { dup2(descriptor, 2) }
        close(descriptor)
      } else if !on, before >= 0 {
        dup2(before, 2)
        close(before)
        before = -1
        try? FileManager.default.removeItem(at: file)
      }
    }
  }

  /// It takes what the whole app writes there. Go's reason comes last, so emptying it costs nothing.
  static func trim() {
    lock.withLock {
      var info = stat()
      guard before >= 0, fstat(2, &info) == 0, info.st_size > most else { return }
      ftruncate(2, 0)
    }
  }
}
