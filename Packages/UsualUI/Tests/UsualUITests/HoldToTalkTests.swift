import Testing

@testable import UsualUI

/// iPhone hold to talk: what the bar says, which buttons the row offers, the held button's
/// glyph, and the keyboard. Rules the Mac's tests cover; the gesture itself is iPhone-only.
@MainActor struct HoldToTalkTests {
    @Test func aHoldOnTheButtonSaysLettingGoSends() {
        #expect(
            DictationBar.holdCaption(talking: true, slidAway: false)
                == "Let go to send. Slide away to cancel.")
        #expect(
            DictationBar.words("", state: .starting, live: nil, talking: true, slidAway: false)
                == .hold(.send))
        #expect(
            DictationBar.words("", state: .listening, live: false, talking: true, slidAway: false)
                == .hold(.send))
        #expect(
            DictationBar.words("", state: .listening, live: nil, talking: true, slidAway: false)
                == .hold(.send))
    }

    @Test func aHoldSlidAwaySaysLettingGoCancels() {
        #expect(DictationBar.holdCaption(talking: true, slidAway: true) == "Let go to cancel")
        #expect(
            DictationBar.words("", state: .listening, live: false, talking: true, slidAway: true)
                == .hold(.cancel))
        #expect(
            DictationBar.words("", state: .starting, live: nil, talking: true, slidAway: true)
                == .hold(.cancel))
    }

    @Test func aHoldReturnedToTheButtonSaysLettingGoSendsAgain() {
        #expect(
            DictationBar.words("", state: .listening, live: false, talking: true, slidAway: false)
                == .hold(.send))
        #expect(
            DictationBar.holdCaption(talking: true, slidAway: false)
                == "Let go to send. Slide away to cancel.")
    }

    @Test func aTapsCaptionsStayAsTheyAre() {
        #expect(DictationBar.words("", state: .starting, live: false) == .preparing)
        #expect(DictationBar.words("", state: .starting, live: nil) == .preparing)
        #expect(DictationBar.words("", state: .listening, live: nil) == .none)
        #expect(DictationBar.words("", state: .listening, live: true) == .none)
        #expect(DictationBar.words("", state: .listening, live: false) == .hint)
        #expect(DictationBar.words("Note:", state: .starting, live: nil) == .words)
        #expect(DictationBar.holdCaption(talking: false, slidAway: false) == nil)
        #expect(
            DictationBar.words("", state: .starting, live: nil, talking: false, slidAway: false)
                == .preparing)
        #expect(
            DictationBar.words("", state: .listening, live: false, talking: false, slidAway: false)
                == .hint)
    }

    /// Between begin (starting) and listening, a tap's caption can be empty (`live` still
    /// unknown). A hold's never is.
    @Test func aHoldsCaptionIsNeverEmptyBetweenBeginAndListening() {
        let states: [Dictation.State] = [.starting, .listening]
        let lives: [Bool?] = [nil, false, true]
        for state in states {
            for live in lives {
                let words = DictationBar.words("", state: state, live: live, talking: true, slidAway: false)
                #expect(words != DictationBar.Words.none, "empty at \(state) live \(String(describing: live))")
                #expect(DictationBar.holdCaption(talking: true, slidAway: false) != nil)
                let away = DictationBar.words("", state: state, live: live, talking: true, slidAway: true)
                #expect(away != DictationBar.Words.none)
            }
        }
        // A tap still goes empty there: live unknown, listening, no words yet.
        #expect(DictationBar.words("", state: .listening, live: nil) == DictationBar.Words.none)
    }

    @Test func duringAHoldTheCancelAndSendButtonsAreNotOffered() {
        #expect(!DictationBar.offersCancel(talking: true))
        #expect(!DictationBar.offersSend(talking: true))
        #expect(DictationBar.offersCancel(talking: false))
        #expect(DictationBar.offersSend(talking: false))
    }

    @Test func afterAHoldTheCancelAndSendButtonsAreOfferedAgain() {
        #expect(DictationBar.offersCancel(talking: false))
        #expect(DictationBar.offersSend(talking: false))
    }

    @Test func theHeldButtonShowsSendThenCancelWhenSlidAway() {
        #expect(DictationBar.holdGlyph(talking: true, slidAway: false) == "arrow.up")
        #expect(DictationBar.holdGlyph(talking: true, slidAway: true) == "xmark")
        #expect(DictationBar.holdGlyph(talking: false, slidAway: false) == nil)
    }

    /// Push-to-talk leaves the keys as they are: up stays up, down stays down. After the hold
    /// they are as they were, so a send does not put them away if they were up.
    @Test func theKeyboardBeforeAHoldEqualsItsStateDuringAndAfter() {
        #expect(DictationBar.start(tapped: false, keyboardUp: true, focused: true, hardwareKeys: false) == .now)
        #expect(DictationBar.start(tapped: false, keyboardUp: false, focused: false, hardwareKeys: false) == .now)
        #expect(DictationBar.keyboardUpAfterHold(wasUp: true) == true)
        #expect(DictationBar.keyboardUpAfterHold(wasUp: false) == false)
        #expect(DictationBar.putsKeyboardAwayAfterHold(wasUp: true) == false)
        #expect(DictationBar.putsKeyboardAwayAfterHold(wasUp: false) == false)
        // A tap still puts the keys down to start.
        #expect(
            DictationBar.start(tapped: true, keyboardUp: true, focused: true, hardwareKeys: false) == .withKeysDown)
    }

    /// The Mac's take still says Preparing, then the timer: none of the iPhone hold captions.
    @Test func theMacsBarAndCaptionsAreUnchanged() {
        #expect(MessageBox.dictationBar == false)
        #expect(DictationBar.words("", state: .starting, live: nil) == .preparing)
        #expect(DictationBar.fill(.starting, sending: false) == .bars)
        #expect(DictationBar.holdCaption(talking: false, slidAway: false) == nil)
    }
}
