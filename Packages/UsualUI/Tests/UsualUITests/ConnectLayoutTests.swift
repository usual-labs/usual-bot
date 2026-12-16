import CoreGraphics
import SwiftUI
import Testing

@testable import UsualUI

/// When the address screen switches to its typing layout, with Sign In on the keys.
struct ConnectLayoutTests {
    /// An iPhone's keys, from the top of the keyboard to the home indicator.
    private let keys: CGFloat = 302

    private func typing(
        _ focused: Bool, _ keyboard: CGFloat, signingIn: Bool = false, textSize: DynamicTypeSize = .large
    ) -> Bool {
        ConnectLayout.isTyping(
            addressFocused: focused, keyboardHeight: keyboard, signingIn: signingIn, textSize: textSize)
    }

    @Test func typingNeedsTheFieldFocusedWithTheKeysUp() {
        #expect(typing(true, keys))
        // Keys down, or up for another field: the whole screen.
        #expect(!typing(false, 0))
        #expect(!typing(false, keys))
        #expect(!typing(true, 0))
    }

    @Test func aHardwareKeyboardKeepsTheWholeScreen() {
        // No keys on screen, or only an iPad's shortcut bar.
        for height: CGFloat in [0, 55, 70, 119] {
            #expect(!typing(true, height))
        }
        #expect(typing(true, 120))
    }

    @Test func signingInIsNeverTyping() {
        #expect(!typing(true, keys, signingIn: true))
    }

    @Test func theLargestTextSizesKeepTheWholeScreen() {
        #expect(typing(true, keys, textSize: .xxLarge))
        // An SE's problem under the field runs under the bar from here.
        for size: DynamicTypeSize in [.xxxLarge, .accessibility1, .accessibility3, .accessibility5] {
            #expect(!typing(true, keys, textSize: size))
            #expect(!ConnectLayout.showsTypingLayout(typing: false, held: true, textSize: size))
        }
    }

    @Test func aSignInStartedWhileTypingHoldsTheLayout() {
        // The keys went down for it: still the typing layout while it's held.
        #expect(ConnectLayout.showsTypingLayout(typing: false, held: true, textSize: .large))
        #expect(ConnectLayout.showsTypingLayout(typing: true, held: false, textSize: .large))
        #expect(!ConnectLayout.showsTypingLayout(typing: false, held: false, textSize: .large))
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
