import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// What the address screen shows. While you type with the on-screen keys up, only what finishing
/// needs stays: Back or Cancel, the title and its line, the address and Sign In. The rest steps
/// out so the field and the button fit above the keys on every iPhone, and comes back when the
/// keys go down. Stepping out is how they fit, not scrolling: asking the form to scroll as the
/// keys come up never worked reliably. (The form does scroll to a problem under the field, once
/// the keys are down or up.) A hardware keyboard covers nothing, so with one nothing steps out.
/// The Mac never reports keys, so it always shows it all.
struct ConnectLayout: Equatable {
    /// The Hermes mark over the title.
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
    /// Typing with the keys up: the bar sits on the keys.
    private(set) var isTyping = false

    /// The shortest on-screen keyboard is taller than this; an iPad's shortcut bar for a hardware
    /// keyboard is shorter.
    static let onScreenKeysHeight: CGFloat = 120

    /// - Parameters:
    ///   - keyboardHeight: how much of the window the keyboard covers above the home indicator,
    ///     0 when it's down.
    ///   - largeText: an accessibility text size.
    ///   - adding: iPhone's Add Gateway, a second-level screen: no mark, so its field starts
    ///     higher, above the bar.
    init(
        addressFocused: Bool, keyboardHeight: CGFloat, signingIn: Bool, largeText: Bool = false,
        adding: Bool = false
    ) {
        showsMark = !adding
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
        isTyping = true
        showsMark = false
        showsFinder = false
        showsCloudMachines = false
        showsScanCode = false
        showsNoteLink = false
        showsIndependentLine = false
        showsIndependentLineInForm = false
    }

    /// Nothing left in the bar.
    var barIsEmpty: Bool { !showsButton && !showsIndependentLine }

    /// How much the keyboard covers above the home indicator, from a view's bottom safe area,
    /// which is the keyboard's or the home indicator's, and the window's, the home indicator's
    /// alone.
    static func keyboardHeight(safeAreaBottom: CGFloat, windowBottom: CGFloat) -> CGFloat {
        max(0, safeAreaBottom - windowBottom)
    }

    /// The bar's side margin, to line up with the form's cells: measured on the address cell
    /// once it's laid out, before that UIKit's own rule for grouped forms, 20 pt from 414 pt
    /// wide (the largest iPhones, iPad) and 16 below. A form lays rows out lazily, so the cell
    /// may not exist yet; an odd measurement is ignored.
    static func cellMargin(measured: CGFloat?, formWidth: CGFloat) -> CGFloat {
        if let measured, (8...40).contains(measured) { return measured }
        return formWidth >= 414 ? 20 : 16
    }

    /// Whether a problem under the field runs into the bar or its fade. Not yet measured, or
    /// gone off screen, it does: scrolling to it then costs nothing when it's clear.
    static func problemNeedsScroll(problemBottom: CGFloat?, barTop: CGFloat?) -> Bool {
        guard let problemBottom, let barTop else { return true }
        return problemBottom > barTop
    }

    /// iPhone: Add Gateway has no Back, so Cancel takes its place at the top left. Signing in,
    /// the waiting card's own Cancel is the one.
    static func showsTopCancel(hasBack: Bool, adding: Bool, signingIn: Bool) -> Bool {
        !hasBack && adding && !signingIn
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
