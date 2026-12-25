import Foundation

#if os(macOS)
    import AppKit
#endif

/// The message box's and the Mac editor's knob. Other knobs keep `ScrollKnob`'s defaults.
enum FieldKnobStyle {
    static let restWidth: CGFloat = 3
    static let activeWidth: CGFloat = 6
    static let idleOpacity: CGFloat = 0.45
    static let activeOpacity: CGFloat = 0.80
    static let trailingInset: CGFloat = 3
    /// How far the field's trailing edge sits inside the box, so the knob can reach the box edge.
    static let boxOutset: CGFloat = 22
}

/// Whether a restyled field knob is drawn, following Show scroll bars.
enum KnobReveal {
    enum Style: Equatable {
        case overlay
        case legacy
    }

    /// `overlay`: while the text is scrolling, or during the flash when it first overflows,
    /// until `idle` says the hide delay has passed. `legacy`: whenever the text overflows.
    static func shows(
        style: Style, overflowing: Bool, focused: Bool, scrolling: Bool, flashing: Bool, idle: Bool
    ) -> Bool {
        guard focused, overflowing else { return false }
        switch style {
        case .legacy:
            return true
        case .overlay:
            if flashing { return true }
            if scrolling { return true }
            return !idle
        }
    }

    #if os(macOS)
        static var systemStyle: Style {
            NSScroller.preferredScrollerStyle == .legacy ? .legacy : .overlay
        }
    #endif
}
