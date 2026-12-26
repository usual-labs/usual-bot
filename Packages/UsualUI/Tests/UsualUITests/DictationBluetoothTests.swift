import AVFoundation
import Foundation
import Testing

@testable import UsualUI

/// Dictation asks for a Bluetooth headset's microphone, sets no preferred input, and starts the
/// microphone again if it stops, as a call does.
@MainActor
@Suite(.serialized)
struct DictationBluetoothTests {
    @Test func bothRecordersAskForTheHeadsetMicrophone() {
        for choice in [SpeechSession.sessionChoice, GatewayRecording.sessionChoice] {
            #expect(choice.category == "record")
            #expect(choice.mode == "measurement")
            #expect(choice.options.contains("allowBluetoothHFP"))
            #expect(choice.options.contains("duckOthers"))
            #expect(choice.options == ["duckOthers", "allowBluetoothHFP"])
        }
        #expect(SpeechSession.sessionChoice == DictationSession.choice)
        #expect(GatewayRecording.sessionChoice == DictationSession.choice)
    }

    @Test func neitherRecorderSetsAPreferredInput() {
        #expect(!DictationSession.choice.setsPreferredInput)
        #expect(!SpeechSession.sessionChoice.setsPreferredInput)
        #expect(!GatewayRecording.sessionChoice.setsPreferredInput)
    }

    @Test func onDeviceRestartsWithTheNewInputFormat() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let session = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: input, clock: { clock.time })
        input.emit(at: clock)
        #expect(session.keepListening())
        input.routeChanged(to: 8_000)
        clock.time += 0.05
        #expect(session.keepListening())
        #expect(session.tappedFormat?.sampleRate == 8_000)
        #expect(input.starts == 2)
        input.emit(at: clock)
        #expect(session.keepListening())
    }

    @Test func gatewayRestartsWithTheNewInputFormatAndKeepsSixteenKilohertz() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let pcm = PCMCount()
        let recording = try GatewayRecording(
            testing: { pcm.add($0.count) }, onLevel: { _ in }, input: input, clock: { clock.time })
        input.emit(at: clock)
        let afterFirst = pcm.bytes
        #expect(afterFirst > 0)
        #expect(recording.seconds > 0)
        input.routeChanged(to: 8_000)
        clock.time += 0.05
        #expect(recording.keepListening())
        #expect(recording.tappedFormat?.sampleRate == 8_000)
        input.emit(at: clock)
        #expect(pcm.bytes > afterFirst)
        recording.stop()
        #expect(FileManager.default.fileExists(atPath: recording.file.path))
        try? FileManager.default.removeItem(at: recording.file)
    }

    @Test func onDeviceEndsAndKeepsTheWordsWhenRestartingKeepsFailing() async throws {
        let box = Box()
        let dictation = Dictation()
        let recognizer = FakeRecognizer()
        recognizer.keepsGoing = false
        await dictation.listen(into: box, with: recognizer)
        recognizer.hears("Ship it")
        #expect(box.text == "Ship it")
        dictation.keepTheMicrophone()
        #expect(box.text == "Ship it")
        #expect(dictation.state == .failed("The microphone stopped. The words so far are kept."))
        #expect(!dictation.isListening)
    }

    @Test func gatewayEndsAndKeepsTheRecordingWhenRestartingKeepsFailing() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let recording = try GatewayRecording(
            testing: { _ in }, onLevel: { _ in }, input: input, clock: { clock.time })
        input.emit(at: clock)
        let seconds = recording.seconds
        #expect(seconds > 0)
        input.refuseStart = true
        input.isRunning = false
        var ended = false
        for _ in 0..<8 {
            clock.time += 1.1
            if !recording.keepListening() {
                ended = true
                break
            }
        }
        #expect(ended)
        #expect(recording.seconds == seconds)
        recording.stop()
        #expect(FileManager.default.fileExists(atPath: recording.file.path))
        try? FileManager.default.removeItem(at: recording.file)
    }

    @Test func aLateFinishAfterANewStartLeavesTheSessionAndTheNewTap() throws {
        let clock = Clock()
        let firstInput = FakeMicInput(sampleRate: 48_000)
        let first = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: firstInput, clock: { clock.time })
        first.stop()
        let secondInput = FakeMicInput(sampleRate: 48_000)
        let second = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: secondInput, clock: { clock.time })
        first.deliverLateFinish()
        #expect(DictationSession.held)
        secondInput.emit(at: clock)
        #expect(secondInput.delivered > 0)
        second.stop()
    }

    @Test func aDelayedGatewayStopAfterANewStartLeavesTheSessionAndTheNewTap() throws {
        let clock = Clock()
        let firstInput = FakeMicInput(sampleRate: 48_000)
        let first = try GatewayRecording(
            testing: { _ in }, onLevel: { _ in }, input: firstInput, clock: { clock.time })
        let secondInput = FakeMicInput(sampleRate: 48_000)
        let pcm = PCMCount()
        let second = try GatewayRecording(
            testing: { pcm.add($0.count) }, onLevel: { _ in }, input: secondInput, clock: { clock.time })
        first.stop()
        #expect(DictationSession.held)
        secondInput.emit(at: clock)
        #expect(pcm.bytes > 0)
        #expect(secondInput.delivered > 0)
        second.stop()
        try? FileManager.default.removeItem(at: first.file)
        try? FileManager.default.removeItem(at: second.file)
    }

    @Test func aLateGatewayStopAfterANewStartLeavesTheSessionAndTheNewTap() throws {
        let clock = Clock()
        let firstInput = FakeMicInput(sampleRate: 48_000)
        let first = try GatewayRecording(
            testing: { _ in }, onLevel: { _ in }, input: firstInput, clock: { clock.time })
        first.stop()
        let secondInput = FakeMicInput(sampleRate: 48_000)
        let pcm = PCMCount()
        let second = try GatewayRecording(
            testing: { pcm.add($0.count) }, onLevel: { _ in }, input: secondInput, clock: { clock.time })
        first.stop()
        first.stop()
        #expect(DictationSession.held)
        secondInput.emit(at: clock)
        #expect(pcm.bytes > 0)
        #expect(secondInput.delivered > 0)
        second.stop()
        try? FileManager.default.removeItem(at: first.file)
        try? FileManager.default.removeItem(at: second.file)
    }

    @Test func anInterruptionHoldsTheWatchUntilItEnds() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let session = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: input, clock: { clock.time })
        input.emit(at: clock)
        input.isRunning = false
        DictationSession.interrupted = true
        for _ in 0..<8 {
            clock.time += 1.1
            #expect(session.keepListening())
        }
        #expect(input.starts == 1)
        DictationSession.interrupted = false
        clock.time += 1.1
        #expect(session.keepListening())
        #expect(input.starts == 2)
        session.stop()
    }

    @Test func aGatewayInterruptionHoldsTheWatchUntilItEnds() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let recording = try GatewayRecording(
            testing: { _ in }, onLevel: { _ in }, input: input, clock: { clock.time })
        input.emit(at: clock)
        input.isRunning = false
        DictationSession.interrupted = true
        for _ in 0..<8 {
            clock.time += 1.1
            #expect(recording.keepListening())
        }
        #expect(input.starts == 1)
        DictationSession.interrupted = false
        clock.time += 1.1
        #expect(recording.keepListening())
        #expect(input.starts == 2)
        recording.stop()
        try? FileManager.default.removeItem(at: recording.file)
    }

    @Test func onDeviceConvertsANewTapFormatForTheRecogniser() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let session = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: input, clock: { clock.time })
        input.emit(at: clock)
        #expect(session.fedFormat?.sampleRate == 48_000)
        #expect(session.lastFedFormat?.sampleRate == 48_000)
        input.routeChanged(to: 8_000)
        clock.time += 0.05
        #expect(session.keepListening())
        #expect(session.tappedFormat?.sampleRate == 8_000)
        input.emit(at: clock)
        #expect(session.fedFormat?.sampleRate == 48_000)
        #expect(session.lastFedFormat?.sampleRate == 48_000)
        #expect(input.delivered > 1)
        session.stop()
    }

    @Test func onDeviceGivesUpAfterRepeatedFailedRestarts() throws {
        let clock = Clock()
        let input = FakeMicInput(sampleRate: 48_000)
        let session = try SpeechSession(
            testing: SpeechCallbacks(onText: { _, _ in }, onLevel: { _ in }, onEnd: { _ in }),
            input: input, clock: { clock.time })
        input.emit(at: clock)
        input.refuseStart = true
        input.isRunning = false
        var ended = false
        for _ in 0..<8 {
            clock.time += 1.1
            if !session.keepListening() {
                ended = true
                break
            }
        }
        #expect(ended)
    }
}

/// Seconds on a clock the test moves.
private final class Clock: @unchecked Sendable {
    var time: TimeInterval = 0
}

private final class PCMCount: @unchecked Sendable {
    private(set) var bytes = 0
    func add(_ count: Int) { bytes += count }
}

/// A microphone a test starts, stops and retunes, with no device.
private final class FakeMicInput: MicInput, @unchecked Sendable {
    var isRunning = false
    var refuseStart = false
    var starts = 0
    var delivered = 0
    private var format: AVAudioFormat
    private var tap: ((AVAudioPCMBuffer) -> Void)?

    init(sampleRate: Double) {
        format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1)!
    }

    func outputFormat() -> AVAudioFormat { format }

    func installTap(
        bufferSize: AVAudioFrameCount, format: AVAudioFormat,
        receive: @escaping (AVAudioPCMBuffer) -> Void
    ) {
        tap = receive
    }

    func removeTap() { tap = nil }

    func prepare() {}

    func start() throws {
        starts += 1
        if refuseStart { throw FakeMicInput.Failed() }
        isRunning = true
    }

    func stop() { isRunning = false }

    /// The engine stopped and the input now has another format, as a headset leaving does.
    func routeChanged(to sampleRate: Double) {
        isRunning = false
        format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1)!
    }

    func emit(at clock: Clock) {
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1024)!
        buffer.frameLength = 1024
        if let samples = buffer.floatChannelData?[0] {
            for index in 0..<1024 { samples[index] = 0.1 }
        }
        tap?(buffer)
        delivered += 1
        clock.time += 0.02
    }

    struct Failed: Error {}
}

@MainActor
private final class Box {
    var text = ""
}

@MainActor
private final class FakeRecognizer: SpeechRecording {
    private var callbacks: SpeechCallbacks?
    var keepsGoing = true

    func start(_ callbacks: SpeechCallbacks) -> FakeRecognizer {
        self.callbacks = callbacks
        return self
    }

    nonisolated func stop() {}

    nonisolated func keepListening() -> Bool {
        MainActor.assumeIsolated { keepsGoing }
    }

    func hears(_ words: String) {
        callbacks?.onText(words, false)
    }
}

extension Dictation {
    fileprivate func listen(into box: Box, with recognizer: FakeRecognizer) async {
        permission = { nil }
        self.recognizer = { recognizer.start($0) }
        await start(after: box.text, current: { box.text }, update: { box.text = $0 })?.value
    }
}
