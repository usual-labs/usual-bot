import CoreGraphics
import Testing

@testable import UsualUI

/// What the address screen shows while you type: the field and Sign In above the keys, on every iPhone.
struct ConnectLayoutTests {
    /// An iPhone's keys, from the top of the keyboard to the bottom of the screen.
    private let keys: CGFloat = 336

    @Test func typingWithTheKeysUpLeavesOnlyTheFieldAndTheButton() {
        let layout = ConnectLayout(addressFocused: true, keyboardHeight: keys, signingIn: false)
        #expect(layout.isTyping)
        #expect(!layout.showsMark)
        #expect(!layout.showsFinder)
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
            #expect(layout.showsMark && layout.showsFinder && layout.showsScanCode && layout.showsIndependentLine)
        }
    }

    @Test func notTypingShowsEverything() {
        let layout = ConnectLayout(addressFocused: false, keyboardHeight: 0, signingIn: false)
        #expect(!layout.isTyping)
        #expect(layout.showsMark && layout.showsFinder && layout.showsCloudMachines && layout.showsScanCode)
        #expect(layout.showsNoteLink && layout.showsCancel)
        #expect(layout.showsButton && layout.showsIndependentLine)
    }

    @Test func signingInShowsTheCardAndOnlyTheLineUnderIt() {
        // Even if the keys haven't gone down yet: the field has made way for the waiting card.
        for focused in [false, true] {
            let layout = ConnectLayout(addressFocused: focused, keyboardHeight: focused ? keys : 0, signingIn: true)
            #expect(!layout.isTyping)
            #expect(layout.showsMark)
            #expect(!layout.showsButton)
            #expect(layout.showsIndependentLine)
        }
    }

    @Test func addingAGatewayStepsCancelAndCloudMachinesOutOnlyWhileTyping() {
        let typing = ConnectLayout(addressFocused: true, keyboardHeight: keys, signingIn: false)
        #expect(!typing.showsCancel)
        #expect(!typing.showsCloudMachines)
        let resting = ConnectLayout(addressFocused: true, keyboardHeight: 0, signingIn: false)
        #expect(resting.showsCancel)
        #expect(resting.showsCloudMachines)
    }
}
