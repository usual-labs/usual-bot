import SwiftUI

extension View {
    /// A tooltip, and what VoiceOver says the control does: `help(_:)` for anything shown inside
    /// a conversation.
    ///
    /// One `help` anywhere in a conversation makes every frame of a scroll slow on the Mac. For
    /// SwiftUI's tooltips AppKit asks, each time the conversation moves, what's under the
    /// pointer, and SwiftUI answers by checking every message again; that also has the window
    /// work out again where it can be dragged. Measured on 300 short messages: 8% of a core
    /// scrolling without one, 30% with one. AppKit's own tooltip, on a view behind the control,
    /// costs nothing while it's still.
    /// `hint: false` where the control says its own hint.
    func tip(_ text: String.LocalizationValue, hint: Bool = true) -> some View {
        tip(String(localized: text), hint: hint)
    }

    /// The same for words that are already what's shown, such as a file's name.
    @_disfavoredOverload
    @ViewBuilder func tip(_ text: String, hint: Bool = true) -> some View {
        #if os(macOS)
            if hint {
                background(Tooltip(text: text)).accessibilityHint(Text(verbatim: text))
            } else {
                background(Tooltip(text: text))
            }
        #else
            help(Text(verbatim: text))
        #endif
    }
}

#if os(macOS)
    private struct Tooltip: NSViewRepresentable {
        let text: String

        func makeNSView(context: Context) -> TooltipView { TooltipView() }

        func updateNSView(_ view: TooltipView, context: Context) {
            if view.toolTip != text { view.toolTip = text }
        }

        final class TooltipView: NSView {
            /// Clicks go to the control it's behind.
            override func hitTest(_ point: NSPoint) -> NSView? { nil }
        }
    }
#endif
