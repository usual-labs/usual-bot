import AVFoundation
import Foundation
import Testing

@testable import UsualUI

/// Gateway-call Speed: the time-pitch node's rate and bypass, a rebuilt graph, and when speech ends.
@Suite(.serialized, .timeLimit(.minutes(6)))
struct CallAudioSpeedTests {
    private func withSpeed(_ speed: Double, _ body: () throws -> Void) rethrows {
        let previous = UserDefaults.standard.object(forKey: CallSettings.speedKey)
        UserDefaults.standard.set(speed, forKey: CallSettings.speedKey)
        defer {
            if let previous {
                UserDefaults.standard.set(previous, forKey: CallSettings.speedKey)
            } else {
                UserDefaults.standard.removeObject(forKey: CallSettings.speedKey)
            }
        }
        try body()
    }

    private func withSpeed(_ speed: Double, _ body: () async throws -> Void) async rethrows {
        let previous = UserDefaults.standard.object(forKey: CallSettings.speedKey)
        UserDefaults.standard.set(speed, forKey: CallSettings.speedKey)
        defer {
            if let previous {
                UserDefaults.standard.set(previous, forKey: CallSettings.speedKey)
            } else {
                UserDefaults.standard.removeObject(forKey: CallSettings.speedKey)
            }
        }
        try await body()
    }

    private func tone(seconds: Double) -> AVAudioPCMBuffer {
        let frames = AVAudioFrameCount(24_000 * seconds)
        let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
        buffer.frameLength = frames
        return buffer
    }

    @Test func theNodeRateEqualsTheSavedSpeed() {
        for speed in CallSettings.speeds {
            withSpeed(speed) {
                let audio = CallAudio(testingPlayback: MuteSwitch())
                GatewayCall.speedGatewayVoice(audio)
                #expect(audio.hasTimePitch)
                #expect(audio.playbackRate == Float(speed))
            }
        }
    }

    @Test func timePitchIsBypassedAtUnityAndForTheOnDeviceVoice() {
        for speed in CallSettings.speeds {
            withSpeed(speed) {
                let onDevice = CallAudio(testingPlayback: MuteSwitch())
                #expect(onDevice.playbackRate == 1)
                #expect(onDevice.timePitchBypassed)

                let gateway = CallAudio(testingPlayback: MuteSwitch())
                GatewayCall.speedGatewayVoice(gateway)
                #expect(gateway.timePitchBypassed == (speed == 1))
            }
        }
    }

    @Test func aRebuiltEngineKeepsTheSavedSpeed() {
        withSpeed(2) {
            let audio = CallAudio(testingPlayback: MuteSwitch())
            GatewayCall.speedGatewayVoice(audio)
            audio.rebuildPlayback()
            #expect(audio.hasTimePitch)
            #expect(audio.playbackRate == Float(2))
            #expect(!audio.timePitchBypassed)
        }
    }

    /// At 2× a one-second buffer ends after half a second of the injected clock.
    @Test func finishedSpeakingAtDoubleSpeedIsHalfTheBuffer() {
        withSpeed(2) {
            var now: TimeInterval = 0
            let audio = CallAudio(testingPlayback: MuteSwitch(), now: { now })
            GatewayCall.speedGatewayVoice(audio)
            audio.play(tone(seconds: 1))
            #expect(audio.isSpeaking)
            now = 0.49
            #expect(audio.isSpeaking)
            now = 0.5
            #expect(!audio.isSpeaking)
        }
    }

    @Test func oneSeventyFiveSetsTheNodeRateWithoutBypass() {
        withSpeed(1.75) {
            let audio = CallAudio(testingPlayback: MuteSwitch())
            GatewayCall.speedGatewayVoice(audio)
            #expect(audio.playbackRate == Float(1.75))
            #expect(!audio.timePitchBypassed)
        }
    }

    @Test func gatewayStartTurnsTheSavedSpeedOn() {
        withSpeed(1.5) {
            let audio = CallAudio(testingPlayback: MuteSwitch())
            #expect(audio.playbackRate == 1)
            GatewayCall.speedGatewayVoice(audio)
            #expect(audio.playbackRate == Float(1.5))
            #expect(!audio.timePitchBypassed)
        }
    }

    @Test func stopSpeakingClearsTheClock() {
        withSpeed(1) {
            var now: TimeInterval = 0
            let audio = CallAudio(testingPlayback: MuteSwitch(), now: { now })
            GatewayCall.speedGatewayVoice(audio)
            audio.play(tone(seconds: 1))
            #expect(audio.isSpeaking)
            audio.stopSpeaking()
            #expect(!audio.isSpeaking)
            #expect(audio.speakingEndsAt == 0)
            now = 10
            audio.play(tone(seconds: 1))
            #expect(audio.speakingEndsAt == 11)
            now = 10.5
            #expect(audio.isSpeaking)
        }
    }

    /// Manual rendering: no output device. Offline rendering fires `.dataRendered`, not `.dataPlayedBack`.
    @Test func queuedBuffersFollowASpeedChangeAndEndWithTheLastCallback() async throws {
        try await withSpeed(1) {
            var now: TimeInterval = 0
            let audio = try CallAudio(testingManual: MuteSwitch(), now: { now })
            defer { audio.shutdown() }
            GatewayCall.speedGatewayVoice(audio)
            audio.play(tone(seconds: 0.5))
            audio.play(tone(seconds: 0.5))
            #expect(audio.speakingEndsAt == 1)
            UserDefaults.standard.set(2.0, forKey: CallSettings.speedKey)
            audio.followSavedSpeed()
            #expect(abs(audio.speakingEndsAt - 0.5) < 0.001)
            #expect(audio.pendingPlayback == 2)
            #expect(audio.isSpeaking)
            // One second of tone at 2× is 12 000 frames; render past that from the sample count.
            var rendered: AVAudioFrameCount = 0
            let limit: AVAudioFrameCount = 24_000
            while audio.pendingPlayback > 0, rendered < limit {
                #expect(audio.isSpeaking)
                #expect(audio.renderPlayback())
                rendered += 4096
                #expect(audio.pendingPlayback > 0 || rendered >= 12_000)
            }
            // The engine calls back on a thread of its own after the render that used a buffer
            // up, so the render can return first: on a busy runner the last callback hadn't come
            // when the frames ran out. Bounded by the suite's time limit, which cancels the sleep.
            do {
                while audio.pendingPlayback > 0 {
                    // sleep-ok: the poll for the engine's own thread; no event to await here.
                    try await Task.sleep(for: .milliseconds(5))
                }
            } catch {
                Issue.record("the last buffer's callback never came: \(audio.pendingPlayback) still pending")
                throw error
            }
            #expect(audio.pendingPlayback == 0)
            #expect(audio.isSpeaking)
            now = audio.speakingEndsAt
            #expect(!audio.isSpeaking)
        }
    }
}
