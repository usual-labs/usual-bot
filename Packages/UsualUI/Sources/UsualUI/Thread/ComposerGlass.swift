import SwiftUI

/// A symbol in one of the message box's round buttons, which are `composerButtonSize` across.
struct ComposerGlyph: View {
    let systemImage: String
    /// The symbol's size in a 28 pt button.
    var scale: CGFloat = 13
    var weight: Font.Weight = .semibold
    /// Send or a call: on the Bot's colour (ink in a room) rather than a bare icon.
    var prominent = false
    /// The box's text colour rather than its secondary one: ✕ and Stop while you dictate, the
    /// buttons to press then, which in grey read as off.
    var inked = false
    /// A spinner in the symbol's place and colour: Send pressed in the iPhone's dictation bar.
    var spinning = false
    /// A colour of its own, over the rest.
    var ink: Color?
    @Environment(\.composerButtonSize) private var size
    @Environment(\.chatContact) private var contact

    var body: some View {
        let side = size - ComposerGlass.inset * 2
        let ink =
            self.ink
            ?? (prominent
                ? (contact == nil ? Theme.primaryInk : Theme.userBubbleInk) : inked ? Theme.ink : Theme.secondaryInk)
        Group {
            if spinning {
                ProgressView().controlSize(.small).tint(ink)
            } else {
                Image(systemName: systemImage)
                    .font(.system(size: size * scale / 28, weight: weight))
                    .foregroundStyle(ink)
            }
        }
        .frame(width: side, height: side)
    }
}

/// The message box's round buttons. The prominent one, Send or a call, is a Liquid Glass circle
/// tinted with the Bot's colour, or ink in a room; like any tinted glass, macOS draws it grey while
/// its window isn't the one you're at. The rest are icons on a plain grey circle, so each reads as
/// a button beside the box's text: as bare icons they read as part of it, and in glass circles as
/// a row of filled discs.
struct ComposerGlass: ViewModifier {
    /// What the glass style draws around a label, so a button comes out `composerButtonSize` across.
    #if os(iOS)
        static let inset: CGFloat = 7
    #else
        static let inset: CGFloat = 4
    #endif
    let prominent: Bool
    /// The plain circle's colour, where it isn't the idle buttons' (`Theme.takeButton`).
    var fill: Color?
    @Environment(\.chatContact) private var contact

    func body(content: Content) -> some View {
        if prominent {
            content.buttonStyle(.clickable(.glassProminent)).tint(contact?.accent ?? Theme.primary).buttonBorderShape(
                .circle)
        } else {
            content.buttonStyle(BareButtonStyle(inset: Self.inset, filled: true, fill: fill))
        }
    }
}

extension View {
    /// A round button in the message box: glass in the Bot's colour if `prominent` (Send, a call,
    /// and Stop on iPhone), an icon on a grey circle otherwise.
    func composerGlass(prominent: Bool = false, fill: Color? = nil) -> some View {
        modifier(ComposerGlass(prominent: prominent, fill: fill))
    }
}
