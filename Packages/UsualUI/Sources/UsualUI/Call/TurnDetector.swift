import Foundation

/// When you start and stop talking, from the microphone's loudness alone: a Gateway call has no
/// recognizer on the device to say so, and a gateway that can't stream sends no words until the
/// end. Speech is a run of samples loud enough over the room's own quiet (`NoiseFloor`); the turn
/// ends after a quiet spell. Words from the gateway, when they come, count as speech too.
///
/// The bar was a fixed −30 dB until December 2026: a MacBook's own microphone, a little way off,
/// heard a voice under it, so the dots moved and no turn ever started.
struct TurnDetector {
    enum Event: Equatable {
        /// You started talking (or, while the Bot talks, talked over it).
        case started
        /// You stopped: the turn is over.
        case ended
    }

    /// How far over the room a voice is, in dB.
    static let margin = 12.0
    /// The bar's limits, in dB: never so low that a hiss counts, never so high that a loud room
    /// can't be spoken over.
    static let lowest = -55.0
    static let highest = -20.0
    /// Talking over the Bot takes at least this, in dB, as every turn did before the bar followed
    /// the room: under it, its own voice leaking through echo cancellation, a cough or typing
    /// would cut it off, and could come back from speech-to-text as your message.
    static let bargeInBar = -30.0
    /// The longest turn: a room that never drops under the bar (wind, a car, music) still ends one.
    static let longestTurn: TimeInterval = 30
    /// The microphone settles as it starts: these first moments start no turn and teach the room
    /// nothing.
    static let settling: TimeInterval = 0.5

    /// How long a voice has to last to count: long enough that a cough or a click doesn't.
    var startAfter = Self.listenAfter
    /// The quiet that ends a turn; On-device calls wait as long after the last word.
    var endAfter: TimeInterval = 1.1

    static let listenAfter: TimeInterval = 0.15
    /// How long you must talk over the Bot to cut it off: longer, so a bit of its own voice that
    /// echo cancellation lets through doesn't.
    static let bargeInAfter: TimeInterval = 0.4

    private(set) var floor = NoiseFloor()
    private(set) var speaking = false
    /// The last turn ran to `longestTurn`: no turn starts until a quiet moment, or a room that never
    /// drops under the bar (wind in the microphone) sends 30 s of it to speech-to-text again and
    /// again, and made-up words could go as your message. Kept through `reset()`: it's the room.
    private(set) var waitsForQuiet = false
    /// The loudest moment of the turn under way, for the trace.
    private(set) var peak = NoiseFloor.silence
    private var loudSince: TimeInterval?
    private var lastVoice: TimeInterval = 0
    private var turnStart: TimeInterval = 0
    private var firstSample: TimeInterval?

    /// What counts as a voice now, in dB.
    var threshold: Double {
        min(max((floor.decibels ?? NoiseFloor.silence) + Self.margin, Self.lowest), Self.highest)
    }

    /// One loudness sample, in dB, at `time` (seconds, any clock that only goes forward). It's
    /// judged against the room as it was before it; `overBot` while the Bot speaks, which takes
    /// a louder voice to cut in (`bargeInBar`).
    mutating func heard(_ decibels: Double, at time: TimeInterval, overBot: Bool = false) -> Event? {
        // Counted from the first live sample: before it there's no buffer yet.
        if firstSample == nil, decibels <= NoiseFloor.nothing { return nil }
        let first = firstSample ?? time
        firstSample = first
        guard time - first >= Self.settling else { return nil }
        let bar = overBot ? max(threshold, Self.bargeInBar) : threshold
        let loud = decibels >= bar
        // While you talk the room climbs slowly: a long sentence's quietest sounds aren't the room.
        floor.add(decibels, at: time, climb: speaking ? NoiseFloor.climbInTurn : NoiseFloor.climb)
        if speaking {
            peak = max(peak, decibels)
            if time - turnStart >= Self.longestTurn {
                speaking = false
                loudSince = nil
                waitsForQuiet = true
                return .ended
            }
        }
        return loud ? voice(at: time, decibels) : quiet(at: time)
    }

    /// A moment of the microphone muted: quiet, and nothing learnt about the room from it.
    mutating func muted(at time: TimeInterval) -> Event? {
        quiet(at: time)
    }

    private mutating func voice(at time: TimeInterval, _ decibels: Double) -> Event? {
        lastVoice = time
        if speaking || waitsForQuiet { return nil }
        let since = loudSince ?? time
        loudSince = since
        guard time - since >= startAfter else { return nil }
        speaking = true
        turnStart = time
        peak = decibels
        return .started
    }

    private mutating func quiet(at time: TimeInterval) -> Event? {
        loudSince = nil
        waitsForQuiet = false
        guard speaking, time - lastVoice >= endAfter else { return nil }
        speaking = false
        return .ended
    }

    /// The gateway heard words at `time`: you're still talking.
    mutating func heardWords(at time: TimeInterval) {
        if speaking { lastVoice = max(lastVoice, time) }
    }

    /// Forgets the turn: the next sample starts afresh. The room stays as learnt.
    mutating func reset() {
        speaking = false
        loudSince = nil
    }
}

/// The microphone's own quiet, in dB: the quietest moment of the last few seconds, which drops at
/// once to a quieter room and climbs slowly to a louder one. Only live samples count: muted
/// moments aren't added, and after a gap (a mute, the Bot's turn) it climbs no faster than it
/// would have in a tenth of a second, so your first words after it aren't taken for the room.
struct NoiseFloor {
    /// What a muted or empty buffer reads as.
    static let silence = -100.0
    /// Quieter than any room: learnt from, it would count the room as a voice for seconds.
    static let nothing = -90.0
    /// How far back the quietest moment is looked for.
    static let window: TimeInterval = 4
    /// How fast it climbs to a louder room, in dB a second.
    static let climb = 6.0
    /// How fast while you're talking: a sentence with no pause in 4 s doesn't become the room.
    static let climbInTurn = 1.0
    /// The most time one step counts.
    static let longestStep: TimeInterval = 0.1

    /// `nil` until the first sample.
    private(set) var decibels: Double?
    private var recent: [(time: TimeInterval, decibels: Double)] = []
    private var last: TimeInterval?

    mutating func add(_ sample: Double, at time: TimeInterval, climb: Double = Self.climb) {
        // A live microphone is never this quiet: it's no buffer yet, or one still settling.
        guard sample > Self.nothing else { return }
        recent.append((time, sample))
        recent.removeAll { time - $0.time > Self.window }
        let quietest = recent.map(\.decibels).min() ?? sample
        if let current = decibels, quietest > current {
            let elapsed = min(max(0, time - (last ?? time)), Self.longestStep)
            decibels = min(quietest, current + climb * elapsed)
        } else {
            decibels = quietest
        }
        last = time
    }

    /// Whether `sample` is clearly more than the room: something is making a sound.
    func isSound(_ sample: Double) -> Bool {
        sample >= max((decibels ?? Self.silence) + 6, TurnDetector.lowest)
    }
}
