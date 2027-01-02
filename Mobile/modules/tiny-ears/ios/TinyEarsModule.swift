import ExpoModulesCore
import TinyASR

/// What `index.ts` calls: tinyasr's models kept on this phone, and one dictation at a time heard with them.
public final class TinyEarsModule: Module, @unchecked Sendable {
  /// Everything that touches the recognizer runs here, in the order it came.
  private let queue = DispatchQueue(label: "usualbot.tiny.ears", qos: .userInitiated)
  private let files = TinyFiles()
  private var hearing: Result<TinyHearing, any Error>?

  public func definition() -> ModuleDefinition {
    Name("TinyEars")
    Events("onShare", "onWords")

    OnCreate { [weak self] in
      self?.files.onShare = { [weak self] share in self?.sendEvent("onShare", ["share": share]) }
    }
    OnDestroy { self.queue.async { self.hearing = nil } }

    Function("has") { (names: [String]) -> Bool in names.allSatisfy(self.files.has) }
    AsyncFunction("fetch") { (name: String, from: URL, sha256: String) async throws in
      try await self.files.fetch(name, from: from, sha256: sha256)
    }
    Function("stopFetching") { self.files.stop() }
    AsyncFunction("keepOnly") { (names: [String]) in self.files.keepOnly(names) }.runOnQueue(queue)

    Function("open") { (token: Int, model: String, voices: String, language: String) in
      self.queue.async {
        self.hearing = Result {
          try TinyHearing(model: self.files.place(model), voices: self.files.place(voices), language: language) { [weak self] events in
            self?.sendEvent("onWords", ["token": token, "events": events])
          }
        }
      }
    }
    Function("push") { (pcm: Data) in self.queue.async { try? self.hearing?.get().push(pcm) } }
    AsyncFunction("finish") { () throws -> String in try self.hearing?.get().finish() ?? "[]" }.runOnQueue(queue)
    // The model takes about 120 MB, so it's only in memory while you dictate.
    Function("close") { self.queue.async { self.hearing = nil } }
  }
}

struct TinyFailure: Error, LocalizedError {
  let errorDescription: String?
}

/// One dictation. Not for two threads at once.
final class TinyHearing {
  private let models: OpaquePointer
  private let session: OpaquePointer
  private let tell: (String) -> Void

  init(model: URL, voices: URL, language: String, tell: @escaping (String) -> Void) throws {
    var why = [CChar](repeating: 0, count: 512)
    guard let models = tinyasr_load_file(model.path, voices.path, &why, why.count) else { throw TinyFailure(errorDescription: String(cString: why)) }
    // Its fast cores alone: a step split with a slow one waits for it.
    var cores: UInt32 = 1
    var size = MemoryLayout<UInt32>.size
    sysctlbyname("hw.perflevel0.physicalcpu", &cores, &size, nil, 0)
    tinyasr_set_threads(models, cores)
    guard let session = tinyasr_session_new(models, language, nil, 0, 0, &why, why.count) else {
      tinyasr_free(models)
      throw TinyFailure(errorDescription: String(cString: why))
    }
    (self.models, self.session, self.tell) = (models, session, tell)
  }

  deinit {
    tinyasr_session_free(session)
    tinyasr_free(models)
  }

  func push(_ pcm: Data) {
    let sound = pcm.withUnsafeBytes { bytes in
      (0..<bytes.count / 2).map { Float(Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self))) / 32_768 }
    }
    guard let events = tinyasr_session_push(session, sound, sound.count).map({ String(cString: $0) }), events != "[]" else { return }
    tell(events)
  }

  func finish() -> String { tinyasr_session_finish(session).map { String(cString: $0) } ?? "[]" }
}
