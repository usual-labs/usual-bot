import AVFoundation
import Speech

/// The phone's own ears and voice, for a call that needs neither the gateway's speech nor anyone
/// else's: Apple's speech recognition on the call's microphone, and its voices into the call's player,
/// so the echo cancelling covers them.
final class PhoneSpeech: @unchecked Sendable {
  /// `ended` once this recognition is over: after silence, about a minute, or a failure.
  var onWords: ((_ token: Int, _ words: String, _ ended: Bool, _ error: NSError?) -> Void)?
  private var recognizer: SFSpeechRecognizer?
  private var recognition: SFSpeechRecognitionTask?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private let synthesizer = AVSpeechSynthesizer()

  static func ask() async -> Bool {
    await withCheckedContinuation { answer in
      SFSpeechRecognizer.requestAuthorization { answer.resume(returning: $0 == .authorized) }
    }
  }

  /// Listens until it ends by itself or `stopHearing`. `false` when this phone can't in that language.
  func hear(_ sound: CallSound, language: String, onDevice: Bool, token: Int) -> Bool {
    stopHearing(sound)
    if recognizer?.locale.identifier != language { recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)) }
    guard let recognizer, recognizer.isAvailable else { return false }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    request.requiresOnDeviceRecognition = onDevice && recognizer.supportsOnDeviceRecognition
    sound.listen(into: request)
    self.request = request
    recognition = recognizer.recognitionTask(with: request) { [weak self] result, error in
      self?.onWords?(token, result?.bestTranscription.formattedString ?? "", error != nil || result?.isFinal == true, error as NSError?)
    }
    return true
  }

  func stopHearing(_ sound: CallSound?) {
    recognition?.cancel()
    recognition = nil
    request = nil
    sound?.listen(into: nil)
  }

  /// No more sound to hear: the last words come once more, with `ended`.
  func finishHearing(_ sound: CallSound?) {
    sound?.listen(into: nil)
    request?.endAudio()
    request = nil
  }

  /// Says it through `sound`. Comes back when all of it is queued, or `false` when it was cut short.
  func say(_ text: String, language: String, speed: Double, voice: String?, through sound: CallSound) async -> Bool {
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice.flatMap(AVSpeechSynthesisVoice.init(identifier:)) ?? Self.voice(for: language)
    utterance.rate = min(AVSpeechUtteranceDefaultSpeechRate * Float(speed), AVSpeechUtteranceMaximumSpeechRate)
    let ending = Once()
    return await withCheckedContinuation { done in
      ending.finish = { done.resume(returning: $0) }
      lastWord = ending
      synthesizer.write(utterance) { buffer in
        guard let sounds = buffer as? AVAudioPCMBuffer, sounds.frameLength > 0 else { return ending.end(true) }
        guard !ending.isOver else { return }
        sound.play(sounds)
      }
    }
  }
  private var lastWord: Once?

  func stopSaying() {
    synthesizer.stopSpeaking(at: .immediate)
    lastWord?.end(false)
    lastWord = nil
  }

  /// The best one installed for the language.
  static func voice(for language: String) -> AVSpeechSynthesisVoice? {
    let code = Locale(identifier: language).language.languageCode?.identifier
    let voices = AVSpeechSynthesisVoice.speechVoices().filter { Locale(identifier: $0.language).language.languageCode?.identifier == code }
    return voices.max { ($0.quality.rawValue, $1.name) < ($1.quality.rawValue, $0.name) } ?? AVSpeechSynthesisVoice(language: language)
  }

  /// The synthesizer's last callback and a stop can come together; only the first counts.
  private final class Once: @unchecked Sendable {
    var finish: ((Bool) -> Void)?
    private let lock = NSLock()
    var isOver: Bool { lock.withLock { finish == nil } }

    func end(_ whole: Bool) {
      let finish = lock.withLock { () -> ((Bool) -> Void)? in
        defer { self.finish = nil }
        return self.finish
      }
      finish?(whole)
    }
  }
}
