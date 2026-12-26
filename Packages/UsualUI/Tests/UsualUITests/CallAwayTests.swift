import Testing

@testable import UsualUI

/// A call that can't carry on while the phone is locked ends with a plain sentence, never silently.
struct CallAwayTests {
    @Test func theLockedMicrophoneSentenceIsTheOneTheTrayShows() {
        #expect(
            CallAway.endedWhileLocked
                == "The call ended: the microphone stopped while the phone was locked.")
    }

    @Test func givingUpOnScreenKeepsTodaysMicrophoneSentence() {
        #expect(CallAway.microphoneStopped() == CallAudio.stopped)
        #expect(CallAway.microphoneStopped() != CallAway.endedWhileLocked)
    }
}
