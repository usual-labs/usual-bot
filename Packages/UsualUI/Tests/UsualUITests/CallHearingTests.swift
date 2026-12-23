import AVFoundation
import Foundation
import Synchronization
import Testing

@testable import UsualUI

/// A call hears a voice by the room it's in, says so when it can't, and mute keeps what it hides.
struct CallHearingTests {
    /// What `detector` made of `seconds` of samples every 50 ms from `start`, each from `decibels`.
    private func feed(
        _ detector: inout TurnDetector, from start: Double, for seconds: Double, overBot: Bool = false,
        _ decibels: (Double) -> Double
    ) -> [(TurnDetector.Event, Double)] {
        var events: [(TurnDetector.Event, Double)] = []
        var time = start
        while time < start + seconds - 0.0001 {
            if let event = detector.heard(decibels(time), at: time, overBot: overBot) { events.append((event, time)) }
            time += 0.05
        }
        return events
    }

    private func feed(
        _ detector: inout TurnDetector, _ decibels: Double, from start: Double, for seconds: Double
    ) -> [TurnDetector.Event] {
        feed(&detector, from: start, for: seconds) { _ in decibels }.map(\.0)
    }

    /// A voice that rises and falls between words, around `level`.
    private func speech(around level: Double) -> (Double) -> Double {
        { time in level + 6 * sin(time * 9) }
    }

    /// A MacBook's own microphone a little way off: the voice at −40 dB in a −60 dB room. Under the
    /// fixed −30 dB bar the dots moved and no turn ever started (December 2026).
    @Test func aQuietMicrophoneStartsAndEndsTurns() {
        var detector = TurnDetector()
        #expect(feed(&detector, -60, from: 0, for: 2).isEmpty)
        let voice = feed(&detector, from: 2, for: 3, speech(around: -40)).map(\.0)
        #expect(voice == [.started])
        #expect(feed(&detector, -60, from: 5, for: 2) == [.ended])
        // And the next one.
        #expect(feed(&detector, from: 7, for: 2, speech(around: -40)).map(\.0) == [.started])
    }

    @Test func steadyNoiseIsNotATurn() {
        var detector = TurnDetector()
        #expect(feed(&detector, from: 0, for: 20) { time in -35 + 1.5 * sin(time * 40) }.isEmpty)
    }

    /// Before the microphone's first buffer, and while it settles, it reads as nothing at all:
    /// learnt as the room, a −35 dB room then counted as you for seconds (seen with the call feed).
    @Test func silenceBeforeTheFirstBufferIsNotTheRoom() {
        var detector = TurnDetector()
        #expect(feed(&detector, NoiseFloor.silence, from: 0, for: 0.3).isEmpty)
        #expect(feed(&detector, from: 0.3, for: 15) { time in -35 + 1.5 * sin(time * 40) }.isEmpty)
    }

    @Test func aLoudRoomStillEndsATurn() {
        var detector = TurnDetector()
        #expect(feed(&detector, -30, from: 0, for: 2).isEmpty)
        #expect(feed(&detector, from: 2, for: 2, speech(around: -12)).map(\.0) == [.started])
        #expect(feed(&detector, -30, from: 4, for: 1.5) == [.ended])
    }

    /// A fan coming on mid-call may start a turn, but the room is learnt and it ends.
    @Test func noiseThatStartsMidCallEnds() {
        var detector = TurnDetector()
        _ = feed(&detector, -60, from: 0, for: 2)
        let events = feed(&detector, from: 2, for: 25) { time in -35 + 1.5 * sin(time * 40) }
        #expect(events.map(\.0) == [.started, .ended])
        #expect((events.last?.1 ?? 99) < 2 + TurnDetector.longestTurn)
        #expect(feed(&detector, from: 27, for: 10) { time in -35 + 1.5 * sin(time * 40) }.isEmpty)
    }

    /// Music or a car never drops under the bar: the turn still ends, after 30 s.
    @Test func aTurnAlwaysEnds() {
        var detector = TurnDetector()
        _ = feed(&detector, -60, from: 0, for: 2)
        let events = feed(&detector, from: 2, for: 40) { time in -15 + 3 * sin(time * 7) }
        #expect(events.first?.0 == .started)
        #expect(events.dropFirst().first?.0 == .ended)
        let length = (events.dropFirst().first?.1 ?? 99) - (events.first?.1 ?? 0)
        #expect(abs(length - TurnDetector.longestTurn) < 0.1)
    }

    /// Wind in the microphone: the capped turn isn't followed by another straight away, which
    /// would send 30 s of it to speech-to-text again and again. A quiet moment ends the wait.
    @Test func aCappedTurnWaitsForAQuietMoment() {
        var detector = TurnDetector()
        var events: [(TurnDetector.Event, Double)] = []
        for step in 0..<320 {
            let time = Double(step) / 10
            if let event = detector.heard(-15, at: time) { events.append((event, time)) }
        }
        #expect(events.map(\.0) == [.started, .ended])
        #expect(abs((events.last?.1 ?? 0) - (events.first?.1 ?? 0) - TurnDetector.longestTurn) < 0.15)
        #expect(detector.waitsForQuiet)
        #expect(detector.heard(-60, at: 32.0) == nil)
        #expect(!detector.waitsForQuiet)
        #expect(detector.heard(-15, at: 32.1) == nil)
        #expect(detector.heard(-15, at: 32.2) == nil)
        #expect(detector.heard(-15, at: 32.3) == .started)
    }

    /// Eight seconds of talk with no pause: the sentence's quietest sounds don't become the room,
    /// so a softer stretch near its end doesn't end the turn.
    @Test func aLongSentenceIsOneTurn() {
        var detector = TurnDetector()
        _ = feed(&detector, -62, from: 0, for: 2)
        // Syllables four times a second, dipping 12 dB between them; softer from 7.5 s to 8.7 s.
        let talk = feed(&detector, from: 2, for: 8) { time in
            (7.5..<8.7).contains(time) ? -49 + 6 * sin(time * 8 * .pi) : -40 + 6 * sin(time * 8 * .pi)
        }
        #expect(talk.map(\.0) == [.started])
        #expect(feed(&detector, -62, from: 10, for: 2) == [.ended])
    }

    /// The microphone's first moments start no turn and aren't the room: settling at −85 to
    /// −67 dB, they made a −50 dB room count as you for seconds.
    @Test func theFirstMomentsAreNotTheRoom() {
        var detector = TurnDetector()
        #expect(feed(&detector, from: 0, for: 0.4) { time in -85 + 45 * time }.isEmpty)
        #expect(feed(&detector, from: 0.4, for: 15) { time in -50 + sin(time * 30) }.isEmpty)
    }

    /// After a mute the room is where it was: talking at once isn't taken for the room.
    @Test func talkingRightAfterAMuteIsATurn() {
        var detector = TurnDetector()
        _ = feed(&detector, -60, from: 0, for: 2)
        var time = 2.0
        while time < 8 {
            _ = detector.muted(at: time)
            time += 0.05
        }
        #expect(feed(&detector, from: 8, for: 2, speech(around: -40)).map(\.0) == [.started])
    }

    /// Over the Bot, a voice must reach −30 dB, as before the bar followed the room: its own voice
    /// leaking through at −40 dB in a −60 dB room, or a cough, doesn't cut it off.
    @Test func cuttingInTakesALouderVoice() {
        var detector = TurnDetector()
        _ = feed(&detector, -60, from: 0, for: 2)
        detector.startAfter = TurnDetector.bargeInAfter
        #expect(feed(&detector, from: 2, for: 3, overBot: true) { time in -40 + 3 * sin(time * 9) }.isEmpty)
        #expect(feed(&detector, from: 5, for: 0.6, overBot: true) { _ in -25 }.map(\.0) == [.started])
    }

    /// Over the Bot's own voice, cutting in still takes 0.4 s of you, not 0.15.
    @Test func cuttingInKeepsItsLongerRule() {
        var detector = TurnDetector()
        _ = feed(&detector, -55, from: 0, for: 2)
        detector.startAfter = TurnDetector.bargeInAfter
        #expect(feed(&detector, -30, from: 2, for: 0.3).isEmpty)
        #expect(feed(&detector, -55, from: 2.3, for: 0.2).isEmpty)
        #expect(feed(&detector, -30, from: 2.5, for: 0.6) == [.started])
    }

    /// Muting mid-turn ends it as a pause would; the room isn't learnt from the muted quiet, so
    /// unmuting in a −45 dB room doesn't count the room as you.
    @Test func mutingEndsATurnAndTeachesNothing() {
        var detector = TurnDetector()
        _ = feed(&detector, -45, from: 0, for: 2)
        #expect(feed(&detector, -15, from: 2, for: 1) == [.started])
        var events: [TurnDetector.Event] = []
        var time = 3.0
        while time < 8 {
            if let event = detector.muted(at: time) { events.append(event) }
            time += 0.05
        }
        #expect(events == [.ended])
        #expect(feed(&detector, -45, from: 8, for: 3).isEmpty)
    }

    // MARK: Never silent

    /// `watch` fed every 100 ms for `seconds`: the notices it raised.
    private func wait(
        _ watch: inout CallWatch, from start: Double, for seconds: Double, sound: (Double) -> Bool
    ) -> [CallWatch.Notice] {
        var raised: [CallWatch.Notice] = []
        var time = start
        while time < start + seconds - 0.0001 {
            if let notice = watch.waiting(isSound: sound(time), at: time) { raised.append(notice) }
            time += 0.1
        }
        return raised
    }

    @Test func soundWithNoTurnSaysSo() {
        var watch = CallWatch()
        #expect(wait(&watch, from: 0, for: 5) { _ in true }.isEmpty)
        #expect(wait(&watch, from: 5, for: 2) { _ in true } == [.notHeard])
        // Said once, not again.
        #expect(wait(&watch, from: 7, for: 10) { _ in true }.isEmpty)
        // Heard at last: the line goes.
        watch.turnStarted()
        #expect(watch.notice == nil)
    }

    /// Speech has pauses: they don't start the count again, a long quiet does.
    @Test func onlyALongQuietStartsTheCountAgain() {
        var watch = CallWatch()
        // Sound two seconds in three, for nine seconds: six of sound.
        #expect(wait(&watch, from: 0, for: 9.5) { time in time.truncatingRemainder(dividingBy: 3) < 2 } == [.notHeard])
        var quiet = CallWatch()
        _ = wait(&quiet, from: 0, for: 4) { _ in true }
        _ = wait(&quiet, from: 4, for: 4.5) { _ in false }
        #expect(wait(&quiet, from: 8.5, for: 4) { _ in true }.isEmpty)
    }

    /// The Bot's turn, or a mute, in between isn't sound.
    @Test func aPauseIsNotSound() {
        var watch = CallWatch()
        _ = wait(&watch, from: 0, for: 3) { _ in true }
        watch.pause()
        #expect(wait(&watch, from: 30, for: 2.5) { _ in true }.isEmpty)
    }

    @Test func twoTurnsWithNoWordsSaySo() {
        var watch = CallWatch()
        #expect(watch.turnEnded(words: 0) == nil)
        #expect(watch.turnEnded(words: 0) == .noWords)
        #expect(watch.turnEnded(words: 0) == nil)
        #expect(watch.notice == .noWords)
        #expect(watch.turnEnded(words: 4) == nil)
        #expect(watch.notice == nil)
        // A turn with words in between starts the count again.
        #expect(watch.turnEnded(words: 0) == nil)
        #expect(watch.turnEnded(words: 3) == nil)
        #expect(watch.turnEnded(words: 0) == nil)
    }

    @Test func theLinesSayWhatToDo() {
        for notice in [CallWatch.Notice.notHeard, .noWords, .tooNoisy] {
            for gateway in [true, false] {
                let text = notice.text(gateway: gateway)
                #expect(text.contains("microphone"))
                #expect(!text.hasSuffix("…") && !text.hasSuffix("..."))
            }
        }
        #expect(CallWatch.Notice.notHeard.text(gateway: false).contains("language"))
    }

    // MARK: Mute

    /// A loud buffer of the microphone's format.
    private func buffer(decibels: Double) -> AVAudioPCMBuffer {
        let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)!
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1024)!
        buffer.frameLength = 1024
        let amplitude = Float(pow(10, decibels / 20) * 2.0.squareRoot())
        for index in 0..<1024 {
            buffer.floatChannelData![0][index] = amplitude * sin(Float(index) * 0.2)
        }
        return buffer
    }

    /// While muted the dots are flat and nothing reaches a turn; unmuted, it does again. So
    /// unmuting mid-turn never sends what was said while muted.
    @Test func mutedAudioGoesNowhere() {
        let mute = MuteSwitch()
        let audio = CallAudio(testing: mute)
        let sent = Mutex(0)
        audio.listen(pcm: { data in sent.withLock { $0 += data.count } })
        audio.heard(buffer(decibels: -20))
        #expect(abs(audio.decibels - -20) < 1)
        let before = sent.withLock { $0 }
        #expect(before > 0)
        mute.isOn = true
        for _ in 0..<5 { audio.heard(buffer(decibels: -20)) }
        #expect(audio.decibels == NoiseFloor.silence)
        #expect(audio.level == 0)
        #expect(sent.withLock { $0 } == before)
        mute.isOn = false
        audio.heard(buffer(decibels: -20))
        #expect(sent.withLock { $0 } > before)
    }
}
