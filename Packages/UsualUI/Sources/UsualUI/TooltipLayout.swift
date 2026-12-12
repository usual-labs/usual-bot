import CoreGraphics
import Foundation

/// What a tooltip shows.
struct TooltipContent: Equatable {
    var text: String
    var shortcut: String?
    /// The window's zoom (`Zoom.factor`), which the tooltip grows by.
    var zoom: CGFloat
}

/// Where a tooltip goes, in screen points with y growing upward, as AppKit counts them.
enum TooltipPlacement {
    /// Between the control and the tooltip.
    static let gap: CGFloat = 6
    /// The least a tooltip keeps from the edges it stays inside.
    static let margin: CGFloat = 4

    /// Centred above `anchor`, or above `clearing`'s top when it's higher, such as the message
    /// box's, so the tooltip doesn't cover the box. Below the control when there's no room above,
    /// and nudged sideways to stay inside `bounds` (the window).
    static func frame(size: CGSize, anchor: CGRect, clearing: CGRect? = nil, within bounds: CGRect) -> CGRect {
        let inside = bounds.insetBy(dx: margin, dy: margin)
        let top = max(anchor.maxY, clearing?.maxY ?? anchor.maxY)
        let above = top + gap
        let below = anchor.minY - gap - size.height
        let y: CGFloat
        if above + size.height <= inside.maxY {
            y = above
        } else if below >= inside.minY {
            y = below
        } else {
            // Room on neither side: over the control, as high as fits.
            y = max(min(above, inside.maxY - size.height), inside.minY)
        }
        let centred = anchor.midX - size.width / 2
        let x = max(min(centred, inside.maxX - size.width), inside.minX)
        return CGRect(x: x, y: y, width: size.width, height: size.height)
    }
}

/// When a tooltip shows.
enum TooltipTiming {
    /// How long the pointer rests on a control before its tooltip shows.
    static let delay: TimeInterval = 0.5
    /// After a tooltip goes because the pointer left, the next control's shows at once for this
    /// long, so moving along a row of buttons reads each one.
    static let warm: TimeInterval = 0.4

    /// How long to wait before showing, given when the last tooltip went because the pointer left.
    static func wait(now: Date, warmSince: Date?) -> TimeInterval {
        guard let warmSince, now.timeIntervalSince(warmSince) < warm else { return delay }
        return 0
    }
}
