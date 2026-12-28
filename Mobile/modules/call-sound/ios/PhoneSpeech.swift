import AVFoundation
import Speech

/// The phone's own ears and voice, for a call that needs neither the gateway's speech nor anyone
/// else's: Apple's speech recognition on the call's microphone, and its voices into the call's player,
/// so the echo cancelling covers them.
final class PhoneSpeech: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
  /// `ended` once this recognition is over: after silence, about a minute, or a failure. `closes` when
  /// the words are a whole sentence: after a pause Apple starts over with the next, in the same one.
  var onWords: ((_ token: Int, _ words: String, _ ended: Bool, _ closes: Bool, _ error: NSError?) -> Void)?
  private var recognizer: SFSpeechRecognizer?
  private var recognition: SFSpeechRecognitionTask?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private let synthesizer = AVSpeechSynthesizer()

  override init() {
    super.init()
    synthesizer.delegate = self
  }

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
      self?.onWords?(
        token, result?.bestTranscription.formattedString ?? "", error != nil || result?.isFinal == true,
        result?.speechRecognitionMetadata != nil, error as NSError?)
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
    let ending = Once(utterance)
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

  /// Before iOS 27 an empty buffer comes last; since, one of a single frame does, and only this says
  /// the sentence is done. It comes on the same thread as the sound, after all of it.
  func speechSynthesizer(_: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    if lastWord?.utterance === utterance { lastWord?.end(true) }
  }

  func stopSaying() {
    synthesizer.stopSpeaking(at: .immediate)
    lastWord?.end(false)
    lastWord = nil
  }

  /// The best one installed for the language: a natural one before a joke or robot voice, then one
  /// with that country's accent.
  static func voice(for language: String) -> AVSpeechSynthesisVoice? {
    let code = Locale(identifier: language).language.languageCode?.identifier
    let voices = AVSpeechSynthesisVoice.speechVoices().filter { Locale(identifier: $0.language).language.languageCode?.identifier == code }
    let isNatural = { (voice: AVSpeechSynthesisVoice) in !["com.apple.speech.synthesis.", "com.apple.eloquence."].contains { voice.identifier.hasPrefix($0) } }
    let score = { (voice: AVSpeechSynthesisVoice) in voice.quality.rawValue * 4 + (isNatural(voice) ? 2 : 0) + (voice.language == language ? 1 : 0) }
    return voices.max { (score($0), $1.name) < (score($1), $0.name) } ?? AVSpeechSynthesisVoice(language: language)
  }

  /// The synthesizer's last callback and a stop can come together; only the first counts.
  private final class Once: @unchecked Sendable {
    var finish: ((Bool) -> Void)?
    let utterance: AVSpeechUtterance
    private let lock = NSLock()

    init(_ utterance: AVSpeechUtterance) { self.utterance = utterance }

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
