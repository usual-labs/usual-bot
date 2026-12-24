import AVFoundation
import Foundation
import Testing

@testable import UsualUI

/// Gateway-call Speed: the time-pitch node's rate, a rebuilt graph, and when speech ends.
@Suite(.serialized)
struct CallAudioSpeedTests {
    private func withSpeed(_ speed: Double, _ body: () -> Void) {
        let previous = UserDefaults.standard.object(forKey: CallSettings.speedKey)
        UserDefaults.standard.set(speed, forKey: CallSettings.speedKey)
        defer {
            if let previous {
                UserDefaults.standard.set(previous, forKey: CallSettings.speedKey)
            } else {
                UserDefaults.standard.removeObject(forKey: CallSettings.speedKey)
            }
        }
        body()
    }

    @Test func theNodeRateEqualsTheSavedSpeed() {
        for speed in CallSettings.speeds {
            withSpeed(speed) {
                let audio = CallAudio(testingPlayback: MuteSwitch())
                #expect(audio.hasTimePitch)
                #expect(audio.playbackRate == Float(speed))
            }
        }
    }

    @Test func aRebuiltEngineKeepsTheSavedSpeed() {
        withSpeed(2) {
            let audio = CallAudio(testingPlayback: MuteSwitch())
            audio.rebuildPlayback()
            #expect(audio.hasTimePitch)
            #expect(audio.playbackRate == Float(2))
        }
    }

    /// At 2× a one-second buffer ends after half a second of the injected clock.
    @Test func finishedSpeakingAtDoubleSpeedIsHalfTheBuffer() {
        withSpeed(2) {
            var now: TimeInterval = 0
            let audio = CallAudio(testingPlayback: MuteSwitch(), now: { now })
            let frames: AVAudioFrameCount = 24_000
            let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
            buffer.frameLength = frames
            audio.play(buffer)
            #expect(audio.isSpeaking)
            now = 0.49
            #expect(audio.isSpeaking)
            now = 0.5
            #expect(!audio.isSpeaking)
        }
    }
}
