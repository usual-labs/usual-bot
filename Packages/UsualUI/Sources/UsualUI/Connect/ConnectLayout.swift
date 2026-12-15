import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// What the address screen shows. While you type with the on-screen keys up, only what finishing
/// needs stays: Back or Cancel, the title and its line, the address and Sign In. The rest steps
/// out so the field and the button fit above the keys on every iPhone, and comes back when the
/// keys go down. The form isn't asked to scroll: that never worked reliably. A hardware keyboard
/// covers nothing, so with one nothing steps out. The Mac never reports keys, so it always shows
/// it all.
struct ConnectLayout: Equatable {
    var showsMark = true
    /// The tailnet's machines, or the switch that turns on built-in Tailscale.
    var showsFinder = true
    /// Add Gateway's Hermes Cloud machines.
    var showsCloudMachines = true
    var showsScanCode = true
    /// A Welcome note's link, such as Open Nous Portal. The note itself stays: it says what to type.
    var showsNoteLink = true
    /// "Sign in with browser" in the bar at the foot of the screen (iPhone).
    var showsButton = true
    /// "Not made by Nous Research." under the button in the bar.
    var showsIndependentLine = true
    /// "Not made by Nous Research." at the end of the form instead: at accessibility text sizes
    /// the bar would otherwise take a third of an SE's screen.
    var showsIndependentLineInForm = false

    /// The shortest on-screen keyboard is taller than this; an iPad's shortcut bar for a hardware
    /// keyboard is shorter.
    static let onScreenKeysHeight: CGFloat = 120

    /// - Parameters:
    ///   - keyboardHeight: how much of the window the keyboard covers above the home indicator,
    ///     0 when it's down.
    ///   - largeText: an accessibility text size.
    init(addressFocused: Bool, keyboardHeight: CGFloat, signingIn: Bool, largeText: Bool = false) {
        if largeText {
            showsIndependentLine = false
            showsIndependentLineInForm = true
        }
        if signingIn {
            // The waiting card replaces the field, so there's nothing to type and no button.
            showsButton = false
            return
        }
        guard addressFocused, keyboardHeight >= Self.onScreenKeysHeight else { return }
        showsMark = false
        showsFinder = false
        showsCloudMachines = false
        showsScanCode = false
        showsNoteLink = false
        showsIndependentLine = false
        showsIndependentLineInForm = false
    }

    /// Typing with the keys up: the bar sits on the keys.
    var isTyping: Bool { !showsMark }
    /// Nothing left in the bar.
    var barIsEmpty: Bool { !showsButton && !showsIndependentLine }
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
                        let covered = max(0, inset - windowBottomInset)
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

    /// The sign-in bar's button: `.inkProminent`'s colours, 52 pt tall, except that disabled it
    /// stays readable. The shared style dims to #161617 on #262629 (1.2:1); this is
    /// `Theme.secondaryInk` on `Theme.selection`, 5.4:1 dark and 5.6:1 light. `.disabled` still
    /// tells VoiceOver it's dimmed.
    struct SignInBarButtonStyle: ButtonStyle {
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
