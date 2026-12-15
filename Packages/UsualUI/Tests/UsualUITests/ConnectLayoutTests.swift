import CoreGraphics
import Testing

@testable import UsualUI

/// When the address screen switches to its typing layout, with Sign In on the keys.
struct ConnectLayoutTests {
    /// An iPhone's keys, from the top of the keyboard to the home indicator.
    private let keys: CGFloat = 302

    @Test func typingNeedsTheFieldFocusedWithTheKeysUp() {
        #expect(ConnectLayout.isTyping(addressFocused: true, keyboardHeight: keys, signingIn: false))
        // Keys down, or up for another field: the whole screen.
        #expect(!ConnectLayout.isTyping(addressFocused: false, keyboardHeight: 0, signingIn: false))
        #expect(!ConnectLayout.isTyping(addressFocused: false, keyboardHeight: keys, signingIn: false))
        #expect(!ConnectLayout.isTyping(addressFocused: true, keyboardHeight: 0, signingIn: false))
    }

    @Test func aHardwareKeyboardChangesNothing() {
        // No keys on screen, or only an iPad's shortcut bar.
        for height: CGFloat in [0, 55, 70, 119] {
            #expect(!ConnectLayout.isTyping(addressFocused: true, keyboardHeight: height, signingIn: false))
        }
        #expect(ConnectLayout.isTyping(addressFocused: true, keyboardHeight: 120, signingIn: false))
    }

    @Test func signingInIsNeverTyping() {
        #expect(!ConnectLayout.isTyping(addressFocused: true, keyboardHeight: keys, signingIn: true))
    }

    @Test func theKeyboardIsWhatItCoversAboveTheHomeIndicator() {
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 336, windowBottom: 34) == 302)
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 34, windowBottom: 34) == 0)
        // An SE has no home indicator.
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 216, windowBottom: 0) == 216)
        #expect(ConnectLayout.keyboardHeight(safeAreaBottom: 0, windowBottom: 34) == 0)
    }

    @Test func theBarsButtonLinesUpWithTheCell() {
        let bar = CGRect(x: 0, y: 500, width: 402, height: 72)
        let cell = CGRect(x: 16, y: 300, width: 370, height: 44)
        #expect(ConnectLayout.barInsets(cell: cell, bar: bar) == (16, 16))
        // Landscape: the form is narrower than the window and centred, past the notch's side.
        let wide = CGRect(x: 0, y: 300, width: 874, height: 72)
        let landscapeCell = CGRect(x: 217, y: 100, width: 440, height: 44)
        #expect(ConnectLayout.barInsets(cell: landscapeCell, bar: wide) == (217, 217))
    }

    @Test func anUnmeasuredCellTakesTheNarrowestInset() {
        let bar = CGRect(x: 0, y: 500, width: 402, height: 72)
        #expect(ConnectLayout.barInsets(cell: nil, bar: bar) == (16, 16))
        #expect(ConnectLayout.barInsets(cell: .zero, bar: bar) == (16, 16))
        // Not laid out yet, the bar has no width.
        #expect(ConnectLayout.barInsets(cell: CGRect(x: 16, y: 0, width: 370, height: 44), bar: .zero) == (16, 16))
    }
}
