import CryptoKit
import Foundation

/// The models, in a folder iOS leaves out of its backups: they can be downloaded again.
final class TinyFiles: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  var onShare: ((Double) -> Void)?
  private let lock = NSLock()
  private var task: URLSessionTask?
  private var watching: NSKeyValueObservation?

  private var folder: URL { URL.applicationSupportDirectory.appending(path: "TinyASR", directoryHint: .isDirectory) }

  /// `name` is the app's own, never one that came from elsewhere.
  func place(_ name: String) -> URL { folder.appending(path: name) }
  func has(_ name: String) -> Bool { FileManager.default.fileExists(atPath: place(name).path) }

  func fetch(_ name: String, from: URL, sha256: String) async throws {
    let (packed, answer) = try await URLSession.shared.download(from: from, delegate: self)
    defer { try? FileManager.default.removeItem(at: packed) }
    guard (answer as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
    let data = try Data(contentsOf: packed, options: .mappedIfSafe)
    guard SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == sha256 else { throw URLError(.cannotDecodeContentData) }
    var kept = folder
    try FileManager.default.createDirectory(at: kept, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try kept.setResourceValues(values)
    try Self.unpacked(data).write(to: place(name), options: .atomic)
  }

  func stop() { lock.withLock { task?.cancel() } }

  func keepOnly(_ names: [String]) {
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where !names.contains(name) {
      try? FileManager.default.removeItem(at: place(name))
    }
  }

  func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
    lock.withLock {
      self.task = task
      watching = task.progress.observe(\.fractionCompleted) { [weak self] progress, _ in self?.onShare?(progress.fractionCompleted) }
    }
  }

  /// Foundation unpacks what's inside a gzip file, not the file: its header and its last 8 bytes come off first.
  private static func unpacked(_ gzip: Data) throws -> Data {
    guard gzip.count > 18 else { throw CocoaError(.fileReadCorruptFile) }
    let flags = gzip[3]
    var at = 10
    if flags & 4 != 0 { at += 2 + Int(gzip[at]) + Int(gzip[at + 1]) << 8 }
    for flag: UInt8 in [8, 16] where flags & flag != 0 {
      while at < gzip.count, gzip[at] != 0 { at += 1 }
      at += 1
    }
    if flags & 2 != 0 { at += 2 }
    guard at < gzip.count - 8 else { throw CocoaError(.fileReadCorruptFile) }
    return try (gzip.subdata(in: at..<gzip.count - 8) as NSData).decompressed(using: .zlib) as Data
  }
}
