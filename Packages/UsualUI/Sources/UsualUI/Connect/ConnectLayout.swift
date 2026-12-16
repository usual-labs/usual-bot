import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// The address screen's two layouts. With the keys down it's the whole screen, Sign In in the
/// form. Typing in the address with the on-screen keys up, only what finishing needs stays: Back
/// or Cancel, the title and its line, the field, and Sign In in a bar on the keys. The rest steps
/// out so the field and the button fit above the keys on every iPhone, and comes back when the
/// keys go down. Stepping out is how they fit, not scrolling: asking the form to scroll as the
/// keys come up never worked reliably. A hardware keyboard covers nothing, so with one the screen
/// stays whole. Neither does the Mac report keys. From the largest standard text size up, a
/// problem under the field no longer fits above the bar on an iPhone SE, so there the screen
/// stays whole too, as it was before the typing layout.
enum ConnectLayout {
    /// The shortest on-screen keyboard is taller than this; an iPad's shortcut bar for a hardware
    /// keyboard is shorter.
    static let onScreenKeysHeight: CGFloat = 120

    /// - Parameter keyboardHeight: how much of the window the keyboard covers above the home
    ///   indicator, 0 when it's down.
    static func isTyping(
        addressFocused: Bool, keyboardHeight: CGFloat, signingIn: Bool, textSize: DynamicTypeSize
    ) -> Bool {
        // Signing in, the waiting card replaces the field.
        addressFocused && keyboardHeight >= onScreenKeysHeight && !signingIn && hasTypingLayout(textSize)
    }

    /// Whether the typing layout is used at all at this text size.
    static func hasTypingLayout(_ textSize: DynamicTypeSize) -> Bool {
        textSize < .xxxLarge
    }

    /// The typing layout shows while typing, or while a `TypingHold` holds it.
    static func showsTypingLayout(typing: Bool, held: Bool, textSize: DynamicTypeSize) -> Bool {
        typing || (held && hasTypingLayout(textSize))
    }

    /// How much the keyboard covers above the home indicator, from a view's bottom safe area,
    /// which is the keyboard's or the home indicator's, and the window's, the home indicator's
    /// alone.
    static func keyboardHeight(safeAreaBottom: CGFloat, windowBottom: CGFloat) -> CGFloat {
        max(0, safeAreaBottom - windowBottom)
    }

    /// The bar's insets that put the button's edges on the address cell's, both measured in the
    /// same space. Until the cell is measured, a grouped form's narrowest inset.
    static func barInsets(cell: CGRect?, bar: CGRect) -> (leading: CGFloat, trailing: CGFloat) {
        guard let cell, cell.width > 0, cell.minX >= bar.minX, cell.maxX <= bar.maxX else { return (16, 16) }
        return (cell.minX - bar.minX, bar.maxX - cell.maxX)
    }
}

/// A sign-in started while typing (Go or the bar's button) keeps the typing layout: the keys go
/// down for it, but the whole screen doesn't flash back, and if it fails the field is still on
/// screen to put the cursor back in. Once the attempt has ended, it holds only until the keys are
/// back up or for `refocusWait`, whichever is first, so a focus that doesn't land (a browser sheet
/// still closing, a hardware keyboard, the app in the background) gives back the whole screen.
struct TypingHold: Equatable {
    enum Phase: Equatable {
        case off
        /// From Go until the attempt ends; the waiting card may show.
        case signingIn
        /// Failed: the cursor is on its way back to the address.
        case refocusing
    }

    static let refocusWait: Duration = .seconds(1)

    private(set) var phase = Phase.off
    /// Counts attempts, so a wait from an earlier one can't end a later one's hold.
    private(set) var attempt = 0

    var holds: Bool { phase != .off }

    /// A sign-in starts, from the typing layout or not.
    mutating func start(typing: Bool) {
        attempt += 1
        phase = typing ? .signingIn : .off
    }

    /// The attempt ended. Returns whether to put the cursor back in the address: only for a held
    /// one that failed with the keys down (the bar's button leaves them up), at a text size that
    /// still has the typing layout.
    mutating func end(failed: Bool, keysUp: Bool, textSize: DynamicTypeSize) -> Bool {
        guard phase == .signingIn else { return false }
        let back = failed && !keysUp && ConnectLayout.hasTypingLayout(textSize)
        phase = back ? .refocusing : .off
        return phase == .refocusing
    }

    /// The keys are up in the address: the usual rules take over.
    mutating func keysCameUp() {
        phase = .off
    }

    /// `refocusWait` after `end` asked for the cursor, for `attempt`.
    mutating func waited(for attempt: Int) {
        if phase == .refocusing, attempt == self.attempt { phase = .off }
    }
}

#if os(iOS)
    extension View {
        /// Keeps `height` at how much of the window the keyboard covers above the home indicator:
        /// 0 when it's down, and for a hardware keyboard only its shortcut bar, if any. Measured
        /// as the chat's bottom bar does (`ChatBars`): a view reaching past the container's safe
        /// area still keeps out of the keyboard's, so its bottom inset is the keyboard's or the
        /// home indicator's; the window's own inset is the home indicator's alone. Read from the
        /// layout, it's right even when the keys were already up as the screen appeared. The
        /// change comes without an animation: rows that step out switch at once, while the
        /// keyboard still carries the bar.
        func readsKeyboardHeight(_ height: Binding<CGFloat>) -> some View {
            background {
                Color.clear
                    .ignoresSafeArea(.container, edges: .bottom)
                    .onGeometryChange(for: CGFloat.self) {
                        $0.safeAreaInsets.bottom
                    } action: { inset in
                        let covered = ConnectLayout.keyboardHeight(
                            safeAreaBottom: inset, windowBottom: windowBottomInset)
                        guard covered != height.wrappedValue else { return }
                        var plain = Transaction(animation: nil)
                        plain.disablesAnimations = true
                        withTransaction(plain) { height.wrappedValue = covered }
                    }
            }
        }

        private var windowBottomInset: CGFloat {
            UIApplication.shared.connectedScenes
                .compactMap { ($0 as? UIWindowScene)?.keyWindow ?? ($0 as? UIWindowScene)?.windows.first }
                .first?.safeAreaInsets.bottom ?? 0
        }
    }
#endif
