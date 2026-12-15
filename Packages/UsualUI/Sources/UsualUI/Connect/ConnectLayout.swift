import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// The address screen's two layouts. With the keys down it's the whole screen, Sign In in the
/// form. Typing in the address with the on-screen keys up, only what finishing needs stays: Back
/// or Cancel, the title and its line, the field, and Sign In in a bar on the keys. The rest steps
/// out so the field and the button fit above the keys on every iPhone, and comes back when the
/// keys go down. Stepping out is how they fit, not scrolling: asking the form to scroll as the
/// keys come up never worked reliably. A hardware keyboard covers nothing, so with one nothing
/// changes. The Mac never reports keys, so it always has the whole screen.
enum ConnectLayout {
    /// The shortest on-screen keyboard is taller than this; an iPad's shortcut bar for a hardware
    /// keyboard is shorter.
    static let onScreenKeysHeight: CGFloat = 120

    /// - Parameter keyboardHeight: how much of the window the keyboard covers above the home
    ///   indicator, 0 when it's down.
    static func isTyping(addressFocused: Bool, keyboardHeight: CGFloat, signingIn: Bool) -> Bool {
        // Signing in, the waiting card replaces the field.
        addressFocused && keyboardHeight >= onScreenKeysHeight && !signingIn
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

    /// Sign In on iPhone: `.inkProminent`'s colours and its large capsule's 52 pt, except that
    /// disabled it stays readable. The shared style dims to #161617 on #262629 (1.2:1); this is
    /// `Theme.secondaryInk` on `Theme.selection`, 5.4:1 dark and 5.6:1 light. `.disabled` still
    /// tells VoiceOver it's dimmed.
    struct SignInButtonStyle: ButtonStyle {
        @Environment(\.isEnabled) private var isEnabled

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .font(.body.weight(.semibold))
                .multilineTextAlignment(.center)
                .foregroundStyle(isEnabled ? Theme.primaryInk : Theme.secondaryInk)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(isEnabled ? Theme.primary : Theme.selection, in: .capsule)
                .contentShape(.capsule)
                .opacity(configuration.isPressed ? 0.7 : 1)
        }
    }
#endif
