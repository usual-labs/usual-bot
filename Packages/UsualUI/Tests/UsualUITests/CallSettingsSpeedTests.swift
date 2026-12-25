import Foundation
import Testing

@testable import UsualUI

/// Call settings Speed: the six steps, snapping a stored value, and what VoiceOver says.
@Suite(.serialized)
struct CallSettingsSpeedTests {
    private func withStoredSpeed(_ stored: Any?, _ body: () throws -> Void) rethrows {
        let previous = UserDefaults.standard.object(forKey: CallSettings.speedKey)
        if let stored {
            UserDefaults.standard.set(stored, forKey: CallSettings.speedKey)
        } else {
            UserDefaults.standard.removeObject(forKey: CallSettings.speedKey)
        }
        defer {
            if let previous {
                UserDefaults.standard.set(previous, forKey: CallSettings.speedKey)
            } else {
                UserDefaults.standard.removeObject(forKey: CallSettings.speedKey)
            }
        }
        try body()
    }

    @Test func speedsAreTheSixQuarterSteps() {
        #expect(CallSettings.speeds == [0.75, 1, 1.25, 1.5, 1.75, 2])
    }

    @Test func steppingMovesOneQuarterAndStopsAtTheEnds() {
        #expect(CallSettings.steppedSpeed(1.5, by: 1) == 1.75)
        #expect(CallSettings.steppedSpeed(1.75, by: 1) == 2)
        #expect(CallSettings.steppedSpeed(0.75, by: -1) == 0.75)
        #expect(CallSettings.steppedSpeed(2, by: 1) == 2)
    }

    @Test func anySliderPositionSnapsToAStep() {
        #expect(CallSettings.snappedSpeed(0.75) == 0.75)
        #expect(CallSettings.snappedSpeed(0.9) == 1)
        #expect(CallSettings.snappedSpeed(1.1) == 1)
        #expect(CallSettings.snappedSpeed(1.6) == 1.5)
        #expect(CallSettings.snappedSpeed(1.7) == 1.75)
        #expect(CallSettings.snappedSpeed(2) == 2)
        #expect(CallSettings.snappedSpeed(0.2) == 0.75)
        #expect(CallSettings.snappedSpeed(2.4) == 2)
    }

    @Test func aStoredValueReadsAsTheNearestStepUntilTheSliderMoves() {
        withStoredSpeed(0) {
            #expect(CallSettings.speed == 0.75)
            #expect(UserDefaults.standard.double(forKey: CallSettings.speedKey) == 0)
        }
        withStoredSpeed(1.1) {
            #expect(CallSettings.speed == 1)
            #expect(UserDefaults.standard.double(forKey: CallSettings.speedKey) == 1.1)
        }
        withStoredSpeed(nil) {
            #expect(CallSettings.speed == 1)
            #expect(UserDefaults.standard.object(forKey: CallSettings.speedKey) == nil)
        }
        withStoredSpeed(1.75) {
            #expect(CallSettings.speed == 1.75)
        }
    }

    @Test func movingTheSpeedWritesCallSpeedAtOnce() {
        withStoredSpeed(1) {
            CallSettings.setSpeed(1.75)
            #expect(UserDefaults.standard.double(forKey: CallSettings.speedKey) == 1.75)
            #expect(CallSettings.speed == 1.75)
        }
    }

    @Test func voiceOverSpeaksTheNumberThenTimes() {
        #expect(CallSettings.spokenSpeed(0.75) == "0.75 times")
        #expect(CallSettings.spokenSpeed(1.25) == "1.25 times")
        #expect(CallSettings.spokenSpeed(2) == "2 times")
    }
}
