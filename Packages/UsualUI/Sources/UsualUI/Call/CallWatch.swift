import Foundation
import HermesKit

/// Where your turn is while a call listens, for the word on the bar.
enum CallEar: Equatable {
    /// Waiting for you to speak.
    case waiting
    /// You're speaking and it's being heard.
    case hearing
    /// Your last turn had no words in it: a moment's "Didn't catch that".
    case missed
}

/// What a call can say about your turns, beyond its phase. On-device and Gateway calls have it;
/// GPT-Live says its own problems (`LiveCall`).
@MainActor protocol CallHearing: AnyObject {
    var ear: CallEar { get }
    var notice: CallWatch.Notice? { get }
}

/// Keeps a call from sitting silent: sound with no turn for a while, or turns with no words,
/// becomes a line on the bar that says what's wrong (`Notice`). Fed while the call listens.
struct CallWatch {
    enum Notice: Equatable {
        /// About six seconds of sound and no turn: too quiet for a Gateway call, or no words
        /// from the recognizer for an On-device one.
        case notHeard
        /// Two turns running came back with no words, or were too short to have any.
        case noWords
        /// A turn ran to its 30 s cap and the room stayed as loud: no turn starts until it drops
        /// (`TurnDetector.waitsForQuiet`). Gateway calls only.
        case tooNoisy
    }

    /// How much sound, in seconds, with no turn before the call says so.
    static let soundFor: TimeInterval = 6
    /// A quiet spell this long starts the count again: it was a noise, not you.
    static let quietFor: TimeInterval = 4

    private(set) var notice: Notice?
    private var sound: TimeInterval = 0
    private var lastSound: TimeInterval?
    private var lastSample: TimeInterval?
    private var emptyTurns = 0

    /// A sample while listening with no turn under way: `isSound` if something is making a sound
    /// over the room. Gives the notice when it's newly raised.
    mutating func waiting(isSound: Bool, at time: TimeInterval) -> Notice? {
        defer { lastSample = time }
        // A gap (the Bot's turn, a mute) isn't sound.
        let step = min(max(0, time - (lastSample ?? time)), 0.25)
        if isSound {
            sound += step
            lastSound = time
        } else if time - (lastSound ?? time) >= Self.quietFor {
            sound = 0
        }
        guard sound >= Self.soundFor, notice == nil else { return nil }
        notice = .notHeard
        return notice
    }

    /// Not listening for a while (the Bot's turn, or muted): the next sample starts afresh.
    mutating func pause() {
        lastSample = nil
    }

    /// A turn started: you're heard.
    mutating func turnStarted() {
        sound = 0
        lastSound = nil
        if notice == .notHeard { notice = nil }
    }

    /// A turn ended with `count` words. Gives the notice when it's newly raised.
    mutating func turnEnded(words count: Int) -> Notice? {
        guard count == 0 else {
            emptyTurns = 0
            notice = nil
            return nil
        }
        emptyTurns += 1
        guard emptyTurns >= 2, notice != .noWords else { return nil }
        notice = .noWords
        return notice
    }

    /// For the trace.
    static func name(_ notice: Notice) -> String {
        switch notice {
        case .notHeard: "not-heard"
        case .noWords: "no-words"
        case .tooNoisy: "too-noisy"
        }
    }
}

extension CallWatch.Notice {
    /// The line on the bar: what's wrong and what to do.
    func text(gateway: Bool) -> String {
        switch self {
        case .notHeard where gateway:
            String(localized: "Can't tell your voice from the room. Speak up or move closer to the microphone.")
        case .notHeard:
            String(
                localized:
                    "No words heard in \(CallSettings.name(of: CallSettings.language)). Check the language in call settings, or move closer to the microphone."
            )
        case .noWords:
            String(localized: "No words heard twice running. Speak up or move closer to the microphone.")
        case .tooNoisy:
            String(
                localized:
                    "Too noisy to tell when you've finished. Move somewhere quieter, or shield the microphone from wind."
            )
        }
    }
}

/// A call's trace lines (`Trace`: never words, only counts, levels and times).
enum CallTrace {
    static func dB(_ value: Double?) -> String {
        value.map { String(Int($0.rounded())) } ?? "none"
    }

    static func words(in text: String) -> Int {
        text.split(whereSeparator: \.isWhitespace).count
    }
}
