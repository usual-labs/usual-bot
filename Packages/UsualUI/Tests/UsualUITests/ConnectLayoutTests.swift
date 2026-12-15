import CoreGraphics
import Testing

@testable import UsualUI

/// What the address screen shows while you type: the field and Sign In above the keys, on every iPhone.
struct ConnectLayoutTests {
    /// An iPhone's keys, from the top of the keyboard to the home indicator.
    private let keys: CGFloat = 302

    @Test func typingWithTheKeysUpLeavesOnlyTheFieldAndTheButton() {
        let layout = ConnectLayout(addressFocused: true, keyboardHeight: keys, signingIn: false)
        #expect(layout.isTyping)
        #expect(!layout.showsMark)
        #expect(!layout.showsFinder)
        #expect(!layout.showsCloudMachines)
        #expect(!layout.showsScanCode)
        #expect(!layout.showsNoteLink)
        #expect(!layout.showsIndependentLine)
        #expect(layout.showsButton)
    }

    @Test func aHardwareKeyboardHidesNothing() {
        // No keys on screen, or only an iPad's shortcut bar.
        for height: CGFloat in [0, 55, 70] {
            let layout = ConnectLayout(addressFocused: true, keyboardHeight: height, signingIn: false)
            #expect(layout == ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false))
            #expect(!layout.isTyping)
        }
    }

    @Test func notTypingShowsEverything() {
        let layout = ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false)
        #expect(!layout.isTyping)
        #expect(layout.showsMark && layout.showsFinder && layout.showsCloudMachines && layout.showsScanCode)
        #expect(layout.showsNoteLink)
        #expect(layout.showsButton && layout.showsIndependentLine && !layout.showsIndependentLineInForm)
    }

    @Test func keysUpForAnotherFieldHideNothing() {
        let layout = ConnectLayout(addressFocused: false, keyboardHeight: keys, signingIn: false)
        #expect(layout == ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false))
    }

    @Test func onlyAKeyboardOfAtLeast120PointsCountsAsKeysOnScreen() {
        #expect(!ConnectLayout(addressFocused: true, keyboardHeight: 119, signingIn: false).isTyping)
        #expect(ConnectLayout(addressFocused: true, keyboardHeight: 120, signingIn: false).isTyping)
    }

    @Test func signingInShowsTheCardAndOnlyTheLineUnderIt() {
        // Even if the keys haven't gone down yet: the field has made way for the waiting card.
        for focused in [false, true] {
            let layout = ConnectLayout(addressFocused: focused, keyboardHeight: focused ? keys : 0, signingIn: true)
            #expect(!layout.isTyping)
            #expect(layout.showsMark)
            #expect(!layout.showsButton)
            #expect(layout.showsIndependentLine)
            #expect(!layout.barIsEmpty)
        }
    }

    @Test func addGatewayNeverShowsTheMark() {
        for (focused, height) in [(false, CGFloat(0)), (true, 0), (true, keys)] {
            let adding = ConnectLayout(addressFocused: focused, keyboardHeight: height, signingIn: false, adding: true)
            #expect(!adding.showsMark)
        }
        #expect(!ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: true, adding: true).showsMark)
        // Without the mark it isn't typing: its other rows stay until the keys are up.
        let resting = ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false, adding: true)
        #expect(!resting.isTyping)
        #expect(resting.showsCloudMachines && resting.showsFinder && resting.showsIndependentLine)
        let typing = ConnectLayout(addressFocused: true, keyboardHeight: keys, signingIn: false, adding: true)
        #expect(typing.isTyping)
        #expect(!typing.showsCloudMachines)
    }

    @Test func accessibilityTextMovesTheLineFromTheBarToTheForm() {
        let resting = ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false, largeText: true)
        #expect(!resting.showsIndependentLine)
        #expect(resting.showsIndependentLineInForm)
        #expect(resting.showsButton)
        let typing = ConnectLayout(addressFocused: true, keyboardHeight: keys, signingIn: false, largeText: true)
        #expect(!typing.showsIndependentLine && !typing.showsIndependentLineInForm)
        #expect(typing.showsButton)
        // Signing in, the bar has nothing left to hold.
        let signingIn = ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: true, largeText: true)
        #expect(signingIn.barIsEmpty)
        #expect(signingIn.showsIndependentLineInForm)
    }

    @Test func theKeyboardIsWhatTheSafeAreaHasBeyondTheHomeIndicator() {
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 336, windowBottom: 34) == 302)
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 34, windowBottom: 34) == 0)
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 260, windowBottom: 0) == 260)
        // Mid-rotation the window can report more than the view: never below 0.
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 0, windowBottom: 21) == 0)
    }

    @Test func theBarsMarginIsTheMeasuredCellsOrUIKitsRule() {
        #expect(ConnectLayout.cellMargin(measured: 20, formWidth: 402) == 20)
        #expect(ConnectLayout.cellMargin(measured: nil, formWidth: 375) == 16)
        #expect(ConnectLayout.cellMargin(measured: nil, formWidth: 402) == 16)
        #expect(ConnectLayout.cellMargin(measured: nil, formWidth: 440) == 20)
        #expect(ConnectLayout.cellMargin(measured: nil, formWidth: 414) == 20)
        // An odd reading, such as a row mid-insert, falls back to the rule.
        #expect(ConnectLayout.cellMargin(measured: 0, formWidth: 440) == 20)
        #expect(ConnectLayout.cellMargin(measured: 120, formWidth: 375) == 16)
    }

    @Test func cancelTakesBacksPlaceOnlyOnAddGateway() {
        #expect(ConnectLayout.showsTopCancel(hasBack: false, adding: true, signingIn: false))
        #expect(!ConnectLayout.showsTopCancel(hasBack: true, adding: true, signingIn: false))
        #expect(!ConnectLayout.showsTopCancel(hasBack: false, adding: false, signingIn: false))
        // Signing in, the waiting card's Cancel is the way out.
        #expect(!ConnectLayout.showsTopCancel(hasBack: false, adding: true, signingIn: true))
    }

    @Test func aProblemScrollsOnlyWhenItRunsIntoTheBar() {
        #expect(!ConnectLayout.problemNeedsScroll(problemBottom: 650, barTop: 722))
        #expect(!ConnectLayout.problemNeedsScroll(problemBottom: 722, barTop: 722))
        #expect(ConnectLayout.problemNeedsScroll(problemBottom: 735, barTop: 722))
        #expect(ConnectLayout.problemNeedsScroll(problemBottom: nil, barTop: 722))
        #expect(ConnectLayout.problemNeedsScroll(problemBottom: 650, barTop: nil))
    }
}
