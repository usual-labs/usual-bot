import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// What the address screen shows. While you type with the on-screen keys up, only what finishing
/// needs stays: Back, the title and its line, the address and Sign In. The rest steps out so the
/// field and the button fit above the keys on every iPhone, and comes back when the keys go down.
/// The form isn't asked to scroll: that never worked reliably. A hardware keyboard covers
/// nothing, so with one nothing steps out. The Mac never reports keys, so it always shows it all.
struct ConnectLayout: Equatable {
    var showsMark = true
    /// The tailnet's machines, or the switch that turns on built-in Tailscale.
    var showsFinder = true
    /// Add Gateway's Hermes Cloud machines.
    var showsCloudMachines = true
    var showsScanCode = true
    /// A Welcome note's link, such as Open Nous Portal. The note itself stays: it says what to type.
    var showsNoteLink = true
    /// Add Gateway's Cancel, which would sit between the field and the button.
    var showsCancel = true
    /// "Sign in with browser" in the bar at the foot of the screen (iPhone).
    var showsButton = true
    /// "Not made by Nous Research." under it.
    var showsIndependentLine = true

    /// The shortest on-screen keyboard is taller than this; an iPad's shortcut bar for a hardware
    /// keyboard is shorter.
    static let onScreenKeysHeight: CGFloat = 120

    /// - Parameter keyboardHeight: how much of the screen the keyboard covers, 0 when it's down.
    init(addressFocused: Bool, keyboardHeight: CGFloat, signingIn: Bool) {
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
        showsCancel = false
        showsIndependentLine = false
    }

    /// Typing with the keys up: the bar sits on the keys.
    var isTyping: Bool { !showsMark }
}

#if os(iOS)
    extension View {
        /// Keeps `height` at how much of the screen the keyboard covers: 0 when it's down, and
        /// for a hardware keyboard only its shortcut bar, if any.
        func readsKeyboardHeight(_ height: Binding<CGFloat>) -> some View {
            onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) {
                note in
                guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
                // The keyboard's frame is in the screen's space; off screen it covers nothing.
                let covered = (note.object as? UIScreen).map { frame.intersection($0.bounds) } ?? frame
                height.wrappedValue = covered.isNull ? 0 : covered.height
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
                height.wrappedValue = 0
            }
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
