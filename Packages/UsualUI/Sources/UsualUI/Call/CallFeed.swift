import AVFoundation
import Foundation
import Speech

/// A voice without a person, for trying calls (Debug builds only; Release has `isOn` false and
/// nothing else). With `USUALBOT_CALL_FEED=<sound file>` the first chat that opens starts a call
/// that hears the file, over and over at real-time pace, instead of the microphone: through the
/// same path the microphone takes (`CallAudio.heard`: loudness, mute, turns, the recognizer or the
/// gateway). With `USUALBOT_CALL_OUT=<file.caf>` what the call plays is written there; the
/// speakers stay silent either way. The engine and language come from launch arguments, which
/// outrank the stored settings without changing them: `-callEngine gateway` (or `apple`,
/// `gpt-live`) and `-callLanguage en_GB`.
struct CallFeed {
    static var isOn: Bool {
        #if DEBUG
            current != nil
        #else
            false
        #endif
    }

    /// What stops a call from hearing you, as `Dictation.permissionProblem` says it. A fed call
    /// never asks for the microphone, which it doesn't use, nor shows the speech recognition prompt.
    static func permissionProblem(speech: Bool) async -> String? {
        #if DEBUG
            if isOn {
                guard speech, SFSpeechRecognizer.authorizationStatus() != .authorized else { return nil }
                return "Debug call feed: speech recognition isn't allowed for this build, and the feed doesn't ask."
            }
        #endif
        return await Dictation.permissionProblem(speech: speech)
    }

    #if DEBUG
        let clip: URL
        let out: URL?

        static var current: CallFeed? {
            let environment = ProcessInfo.processInfo.environment
            guard let clip = environment["USUALBOT_CALL_FEED"], !clip.isEmpty else { return nil }
            return CallFeed(
                clip: URL(filePath: clip), out: environment["USUALBOT_CALL_OUT"].map { URL(filePath: $0) })
        }

        @MainActor private static var started = false

        /// `true` once a launch, for the first chat that can call.
        @MainActor static func startsCall() -> Bool {
            guard isOn, !started else { return false }
            started = true
            return true
        }

        /// Plays the clip into a call and records what the call plays.
        final class Player: @unchecked Sendable {
            // @unchecked: `clip` never changes; the rest is touched only on `queue`.
            private let clip: AVAudioPCMBuffer
            private let queue = DispatchQueue(label: "UsualBot.CallFeed", qos: .userInitiated)
            private var timer: DispatchSourceTimer?
            private var sent: AVAudioFramePosition = 0
            private var output: AVAudioFile?
            private let playback: AVAudioPlayerNode
            /// After time-pitch, so a recording at 2× is half as long.
            private let recordedFrom: AVAudioNode
            static let chunk: AVAudioFrameCount = 1024

            var sampleRate: Double { clip.format.sampleRate }

            init(_ feed: CallFeed, playback: AVAudioPlayerNode, recordedFrom: AVAudioNode, format: AVAudioFormat) throws
            {
                let file = try AVAudioFile(forReading: feed.clip)
                guard
                    let clip = AVAudioPCMBuffer(
                        pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))
                else { throw CallAudio.Problem(message: "The feed's clip couldn't be read.") }
                try file.read(into: clip)
                guard clip.frameLength > 0 else { throw CallAudio.Problem(message: "The feed's clip is empty.") }
                self.clip = clip
                self.playback = playback
                self.recordedFrom = recordedFrom
                if let out = feed.out {
                    let output = try AVAudioFile(forWriting: out, settings: format.settings)
                    self.output = output
                    recordedFrom.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
                        try? output.write(from: buffer)
                    }
                }
            }

            /// Hands `heard` a buffer of the clip as often as a microphone would, looping.
            func start(_ heard: @escaping @Sendable (AVAudioPCMBuffer) -> Void) {
                let began = ProcessInfo.processInfo.systemUptime
                let timer = DispatchSource.makeTimerSource(queue: queue)
                let chunk = Double(Self.chunk) / sampleRate
                timer.schedule(deadline: .now(), repeating: chunk, leeway: .milliseconds(2))
                timer.setEventHandler { [weak self] in
                    guard let self else { return }
                    let due = AVAudioFramePosition((ProcessInfo.processInfo.systemUptime - began) * sampleRate)
                    while due - sent >= AVAudioFramePosition(Self.chunk) {
                        heard(next())
                    }
                }
                queue.sync { self.timer = timer }
                timer.resume()
            }

            private func next() -> AVAudioPCMBuffer {
                let buffer = AVAudioPCMBuffer(pcmFormat: clip.format, frameCapacity: Self.chunk)!
                buffer.frameLength = Self.chunk
                let length = AVAudioFramePosition(clip.frameLength)
                for channel in 0..<Int(clip.format.channelCount) {
                    guard let from = clip.floatChannelData?[channel], let to = buffer.floatChannelData?[channel]
                    else { continue }
                    for frame in 0..<Int(Self.chunk) {
                        to[frame] = from[Int((sent + AVAudioFramePosition(frame)) % length)]
                    }
                }
                sent += AVAudioFramePosition(Self.chunk)
                return buffer
            }

            func stop() {
                queue.sync {
                    timer?.cancel()
                    timer = nil
                    if output != nil { recordedFrom.removeTap(onBus: 0) }
                    output = nil
                }
            }
        }
    #endif
}
