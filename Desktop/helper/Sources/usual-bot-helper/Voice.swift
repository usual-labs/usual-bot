import AVFoundation
import HelperCore

/// The Mac's voices as sound for a page to play. One sentence at a time: a synthesizer asked to
/// write another before it's done cuts the first short.
@MainActor
final class MacVoice: NSObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    private let send: (Reply) -> Void
    /// The sentence being said; `nil` once it's done or cut off, and what still comes isn't wanted.
    private var token: Int?
    /// That sentence, so the end of one cut off isn't taken for the end of the next.
    private var utterance: AVSpeechUtterance?
    /// The synthesizer gives a hundredth of a second at a time: joined, so a sentence is a few lines.
    private var waiting = Data()
    private var rate = 0
    private static let lineBytes = 16_000

    init(send: @escaping (Reply) -> Void) {
        self.send = send
        super.init()
        synthesizer.delegate = self
    }

    static var installed: [SpeechVoice] {
        AVSpeechSynthesisVoice.speechVoices().map {
            SpeechVoice(id: $0.identifier, name: $0.name, lang: $0.language, quality: $0.quality.rawValue)
        }
    }

    /// `text` in `said` events, the last with `ended`.
    func say(_ request: Request, token: Int) {
        self.token = token
        waiting = Data()
        let language = request.language ?? Locale.current.identifier(.bcp47)
        let utterance = AVSpeechUtterance(string: request.text ?? "")
        utterance.voice =
            SpeechVoice.pick(request.voice, for: language, from: Self.installed)
            .flatMap { AVSpeechSynthesisVoice(identifier: $0.id) } ?? AVSpeechSynthesisVoice(language: language)
        utterance.rate = min(
            AVSpeechUtteranceDefaultSpeechRate * Float(request.speed ?? 1), AVSpeechUtteranceMaximumSpeechRate)
        self.utterance = utterance
        synthesizer.write(utterance) { @Sendable [weak self] buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else {
                self?.hop { $0.end(token) }
                return
            }
            let sound = Self.sound(pcm)
            let rate = Int(pcm.format.sampleRate)
            self?.hop { $0.add(sound, rate, token) }
        }
    }

    func stop() {
        token = nil
        synthesizer.stopSpeaking(at: .immediate)
    }

    /// Before macOS 27 an empty buffer comes last; since, one of a single frame does, and only this
    /// says the sentence is done.
    nonisolated func speechSynthesizer(_: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let finished = ObjectIdentifier(utterance)
        hop { voice in
            guard let token = voice.token, let saying = voice.utterance, ObjectIdentifier(saying) == finished else { return }
            voice.end(token)
        }
    }

    /// Everything goes through the main queue in the order it came, so the end can't overtake sound.
    private nonisolated func hop(_ work: @escaping @MainActor @Sendable (MacVoice) -> Void) {
        DispatchQueue.main.async { MainActor.assumeIsolated { work(self) } }
    }

    private func add(_ sound: Data, _ rate: Int, _ token: Int) {
        guard token == self.token else { return }
        self.rate = rate
        waiting.append(sound)
        if waiting.count >= Self.lineBytes { flush(token, ended: false) }
    }

    private func end(_ token: Int) {
        guard token == self.token else { return }
        flush(token, ended: true)
        self.token = nil
        utterance = nil
    }

    private func flush(_ token: Int, ended: Bool) {
        var event = Reply(event: "said")
        event.token = token
        if !waiting.isEmpty {
            event.pcm = waiting
            event.rate = rate
        }
        if ended { event.ended = true }
        waiting = Data()
        send(event)
    }

    private nonisolated static func sound(_ buffer: AVAudioPCMBuffer) -> Data {
        let count = Int(buffer.frameLength)
        let step = buffer.stride
        if let floats = buffer.floatChannelData {
            return PCM16.data((0..<count).lazy.map { floats[0][$0 * step] })
        }
        if let whole = buffer.int16ChannelData {
            return PCM16.data((0..<count).lazy.map { whole[0][$0 * step] })
        }
        return Data()
    }
}
