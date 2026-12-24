import SwiftUI

extension View {
    /// A tooltip, and what VoiceOver says the control does: every control's tooltip, in place of
    /// `help(_:)`. On the Mac it's the app's own (`TooltipCenter`): a label over the control, with
    /// its keyboard shortcut in grey. On iPhone it's `help`, which shows nothing without a pointer
    /// but is read as the hint.
    ///
    /// Not `help` on the Mac: one `help` anywhere in a conversation makes every frame of a scroll
    /// slow. For SwiftUI's tooltips AppKit asks, each time the conversation moves, what's under the
    /// pointer, and SwiftUI answers by checking every message again; that also has the window work
    /// out again where it can be dragged. Measured on 300 short messages: 8% of a core scrolling
    /// without one, 30% with one. A view behind the control, as AppKit's own `toolTip` was, costs
    /// nothing while it's still. And content `help`s sometimes didn't show at all (December 2026).
    ///
    /// `shortcut`: the keys that do the same, shown after the label; only keys that work there.
    /// VoiceOver hears them only where they're `spoken` (`TipShortcut`). `hint: false` where the
    /// control says its own hint (the Mac only: iPhone's `help` always sets one).
    func tip(_ text: String.LocalizationValue, shortcut: TipShortcut? = nil, hint: Bool = true) -> some View {
        tip(String(localized: text), shortcut: shortcut, hint: hint)
    }

    /// The same for words that are already what's shown, such as a file's name.
    @_disfavoredOverload
    @ViewBuilder func tip(_ text: String, shortcut: TipShortcut? = nil, hint: Bool = true) -> some View {
        #if os(macOS)
            // An empty tip shows nothing, as `help("")` didn't.
            let anchored = background(TooltipAnchor(text: text, shortcut: shortcut?.keys))
            if hint, !text.isEmpty {
                anchored.accessibilityHint(Text(verbatim: TipShortcut.said(text, shortcut)))
            } else {
                anchored
            }
        #else
            help(Text(verbatim: TipShortcut.said(text, shortcut)))
        #endif
    }

    /// A tooltip on the Mac only, for controls iPhone shows no tooltip on: iPhone's `help` would
    /// give them a VoiceOver hint they didn't have.
    func macTip(_ text: String.LocalizationValue, shortcut: TipShortcut? = nil, hint: Bool = true) -> some View {
        macTip(String(localized: text), shortcut: shortcut, hint: hint)
    }

    @_disfavoredOverload
    @ViewBuilder func macTip(_ text: String, shortcut: TipShortcut? = nil, hint: Bool = true) -> some View {
        #if os(macOS)
            tip(text, shortcut: shortcut, hint: hint)
        #else
            self
        #endif
    }

    /// The system's tooltip, for a button in the window's toolbar only: SwiftUI makes those native
    /// toolbar items, which drop the view behind the control `tip` needs, and with it the tooltip
    /// and VoiceOver's help (seen in December 2026). The shortcut goes in the text there.
    func systemTip(_ text: String.LocalizationValue, shortcut: TipShortcut? = nil) -> some View {
        let text = String(localized: text)
        #if os(macOS)
            return help(Text(verbatim: shortcut.map { "\(text) (\($0.keys))" } ?? text))
        #else
            return help(Text(verbatim: TipShortcut.said(text, shortcut)))
        #endif
    }
}

#if os(macOS)
    /// The view behind a control that notices the pointer and asks `TooltipCenter` for its tooltip.
    private struct TooltipAnchor: NSViewRepresentable {
        let text: String
        let shortcut: String?

        func makeNSView(context: Context) -> TooltipAnchorView { TooltipAnchorView() }

        func updateNSView(_ view: TooltipAnchorView, context: Context) {
            // Under something drawn over the window, the pointer is on that, not on this control.
            let content = TooltipContent(
                text: context.environment.tooltipsCovered ? "" : text, shortcut: shortcut,
                zoom: Zoom.factor(context.environment.windowZoom))
            view.clearance = context.environment.tooltipClearance
            guard view.content != content else { return }
            view.content = content
            TooltipCenter.shared.changed(view)
        }

        static func dismantleNSView(_ view: TooltipAnchorView, coordinator: ()) {
            TooltipCenter.shared.exited(view)
        }
    }

    final class TooltipAnchorView: NSView {
        var content = TooltipContent(text: "", shortcut: nil, zoom: 1)
        /// The innermost box whose top a tooltip clears, such as the message box; the boxes around
        /// it, such as the box with the bars over it, are its `enclosing` ones.
        weak var clearance: TooltipClearance?

        /// Clicks go to the control it's behind.
        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if window == nil {
                TooltipCenter.shared.exited(self)
            } else if trackingAreas.isEmpty {
                // Always on: `TooltipCenter` shows nothing unless the window is key, which a
                // panel that doesn't make the app active (⌥Space) can be. One area per control, as
                // AppKit's `toolTip` kept one rect per view; not yet measured against it while
                // scrolling (`USUALBOT_SCROLL_BENCH`, December 2026).
                addTrackingArea(
                    NSTrackingArea(
                        rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
            }
        }

        override func mouseEntered(with event: NSEvent) { TooltipCenter.shared.entered(self) }
        override func mouseExited(with event: NSEvent) { TooltipCenter.shared.exited(self) }

        /// The control's frame on screen.
        var screenFrame: CGRect? { window?.convertToScreen(convert(bounds, to: nil)) }

        /// The boxes the tooltip clears, the innermost first, on screen.
        var clearing: [TooltipPlacement.Clearing] {
            sequence(first: clearance, next: { $0?.enclosing }).compactMap { box in
                box?.screenFrame.map {
                    TooltipPlacement.Clearing(frame: $0, always: box?.always == true, beside: box?.beside == true)
                }
            }
        }
    }

    /// A container, such as the message box with the bars over it, whose controls show their
    /// tooltips over its top edge rather than over the box itself or the bar above a control.
    @MainActor final class TooltipClearance {
        weak var view: NSView?
        /// Cleared however far its top is from the control (`TooltipPlacement.Clearing`).
        var always = false
        /// Stood beside rather than cleared (`TooltipPlacement.Clearing.beside`).
        var beside = false
        /// The box around this one whose top a tooltip may clear too.
        weak var enclosing: TooltipClearance?

        var screenFrame: CGRect? {
            guard let view, let window = view.window else { return nil }
            return window.convertToScreen(view.convert(view.bounds, to: nil))
        }
    }

    extension EnvironmentValues {
        @Entry var tooltipClearance: TooltipClearance? = nil
        /// Something in the same window covers these controls, such as the picture viewer: a
        /// tracking area can't tell, so their tooltips are off.
        @Entry var tooltipsCovered = false
    }

    extension View {
        /// Turns off the tooltips of the controls in this view while `covered`, for what's drawn
        /// over them in the same window. Sheets are windows of their own and need nothing.
        func coversTooltips(_ covered: Bool) -> some View {
            transformEnvironment(\.tooltipsCovered) { $0 = $0 || covered }
        }

        /// The controls inside show their tooltips above this view's top edge: `always`, as the
        /// message box does for its own buttons, or only when that's within
        /// `TooltipPlacement.reach` of where the tooltip would be, as for the bars over the box.
        func tooltipClearance(always: Bool = false) -> some View { modifier(ClearsTooltips(always: always)) }

        /// This view is `mark`: tooltips of the controls given it (`tooltipsBeside`) go before it,
        /// level with their control, where there's room, and otherwise as they would.
        func tooltipMark(_ mark: TooltipClearance) -> some View { modifier(MarksTooltips(mark: mark)) }

        func tooltipsBeside(_ mark: TooltipClearance) -> some View { environment(\.tooltipClearance, mark) }
    }

    private struct MarksTooltips: ViewModifier {
        let mark: TooltipClearance
        @Environment(\.tooltipClearance) private var enclosing

        func body(content: Content) -> some View {
            // Outside `tooltipsBeside` on the mark's own control, so `enclosing` is the box's.
            content.background(ClearanceView(clearance: mark, always: false, beside: true, enclosing: enclosing))
        }
    }

    private struct ClearsTooltips: ViewModifier {
        let always: Bool
        @State private var clearance = TooltipClearance()
        @Environment(\.tooltipClearance) private var enclosing

        func body(content: Content) -> some View {
            content
                .environment(\.tooltipClearance, clearance)
                .background(ClearanceView(clearance: clearance, always: always, beside: false, enclosing: enclosing))
        }
    }

    private struct ClearanceView: NSViewRepresentable {
        let clearance: TooltipClearance
        let always: Bool
        let beside: Bool
        let enclosing: TooltipClearance?

        func makeNSView(context: Context) -> NSView {
            let view = PassThroughView()
            updateNSView(view, context: context)
            return view
        }

        func updateNSView(_ view: NSView, context: Context) {
            clearance.view = view
            clearance.always = always
            clearance.beside = beside
            clearance.enclosing = enclosing
        }

        private final class PassThroughView: NSView {
            override func hitTest(_ point: NSPoint) -> NSView? { nil }
        }
    }
#else
    extension View {
        func tooltipClearance(always: Bool = false) -> some View { self }
        func coversTooltips(_ covered: Bool) -> some View { self }
    }
#endif
