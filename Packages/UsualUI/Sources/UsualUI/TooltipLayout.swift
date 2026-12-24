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
    /// The most a box that isn't `always` cleared may lift a tooltip, at actual size: about one
    /// bar over the message box, such as the one whose Stop sits right over the mic. A tooltip
    /// lifted further would sit over the chat, far from what it names, as a queued message's
    /// buttons' did (December 2026), so it stays by its control.
    static let reach: CGFloat = 40

    /// A box whose top a tooltip goes over rather than cover it.
    struct Clearing: Equatable {
        var frame: CGRect
        /// Cleared however far its top is, as the message box is for its own buttons; otherwise
        /// only within `reach`.
        var always = false
        /// Not cleared but stood beside: the tooltip goes before (left of) it, level with the
        /// control, as the call tray's do over its time and voice, where it covers no control.
        var beside = false
    }

    /// From a box stood beside to the label: the label's shadow room (`TooltipPanel.inset`), so
    /// the tooltip's window ends at the box and the pointer on it keeps its shape.
    static let besideGap: CGFloat = 12

    /// Centred above `anchor`, or above the boxes in `clearing` (the innermost first), such as the
    /// message box and the bars over it, so the tooltip covers none of them. Each box lifts it
    /// only while it's `always` or its top is within `reach` of where the tooltip would sit:
    /// past that the tooltip stays just over the control, covering the row above while the
    /// pointer rests there. Below the control when there's no room above, beside it when there's
    /// none below either, and nudged sideways to stay inside `bounds` (the window). Over the
    /// control only when nothing else fits.
    static func frame(
        size: CGSize, anchor: CGRect, clearing: [Clearing] = [], zoom: CGFloat = 1, within bounds: CGRect
    ) -> CGRect {
        let inside = bounds.insetBy(dx: margin, dy: margin)
        if let box = clearing.first, box.beside {
            let x = box.frame.minX - besideGap - size.width
            let y = max(min(anchor.midY - size.height / 2, inside.maxY - size.height), inside.minY)
            if x >= inside.minX { return CGRect(x: x, y: y, width: size.width, height: size.height) }
        }
        var top = anchor.maxY
        for box in clearing where !box.beside && box.frame.maxY > top {
            guard box.always || box.frame.maxY - top <= reach * zoom else { break }
            top = box.frame.maxY
        }
        let above = top + gap
        let below = anchor.minY - gap - size.height
        let centred = max(min(anchor.midX - size.width / 2, inside.maxX - size.width), inside.minX)
        func placed(x: CGFloat, y: CGFloat) -> CGRect {
            CGRect(x: x, y: y, width: size.width, height: size.height)
        }
        if above + size.height <= inside.maxY { return placed(x: centred, y: above) }
        if below >= inside.minY { return placed(x: centred, y: below) }
        let level = max(min(anchor.midY - size.height / 2, inside.maxY - size.height), inside.minY)
        let before = anchor.minX - gap - size.width
        if before >= inside.minX { return placed(x: before, y: level) }
        let after = anchor.maxX + gap
        if after + size.width <= inside.maxX { return placed(x: after, y: level) }
        // Room nowhere: over the control, as high as fits.
        return placed(x: centred, y: max(min(above, inside.maxY - size.height), inside.minY))
    }
}

extension TooltipPlacement {
    /// The tooltip's window: the label with `inset` of room around it for its shadow, except
    /// toward its control, where the room stops at the control's edge. The window takes no clicks,
    /// but while it covered a control's edge, the pointer there turned to the arrow, and stayed the
    /// arrow on the next control it went to (the footer's round button, December 2026).
    static func window(label: CGRect, inset: CGFloat, anchor: CGRect) -> CGRect {
        var minX = label.minX - inset
        var maxX = label.maxX + inset
        var minY = label.minY - inset
        var maxY = label.maxY + inset
        if label.minY >= anchor.maxY {
            minY = max(minY, anchor.maxY)
        } else if label.maxY <= anchor.minY {
            maxY = min(maxY, anchor.minY)
        } else if label.maxX <= anchor.minX {
            maxX = min(maxX, anchor.minX)
        } else if label.minX >= anchor.maxX {
            minX = max(minX, anchor.maxX)
        }
        return CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
    }

    /// What a tooltip stays inside: the window, or for a popover the window it hangs from as well,
    /// since a small popover would push the label onto its own control; never off the screen.
    static func bounds(window: CGRect, parent: CGRect?, screen: CGRect?) -> CGRect {
        let area = parent.map { $0.union(window) } ?? window
        guard let screen, area.intersects(screen) else { return area }
        return area.intersection(screen)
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

/// What decides when a tooltip shows and goes, apart from AppKit so it can be tested: the anchors
/// are the controls' views, `Hooks` reach the window, the clock and the panel.
@MainActor final class TooltipMachine<Anchor: AnyObject> {
    struct Hooks {
        var now: () -> Date
        /// Runs `action` after a delay; the returned closure cancels it.
        var after: (TimeInterval, @escaping @MainActor () -> Void) -> () -> Void
        /// Whether the anchor can show its tooltip now: it has words, its window is in front, the
        /// pointer is on it.
        var canShow: (Anchor) -> Bool
        var present: (Anchor, _ fading: Bool) -> Void
        var dismiss: () -> Void
        /// Watching clicks, scrolls and keys, while a tooltip is waiting or up.
        var monitor: (Bool) -> Void
        /// Whether the pointer is still on the control, whatever AppKit just said.
        var pointerStillOn: (Anchor) -> Bool = { _ in false }
        /// Where the pointer is, on screen.
        var pointer: () -> CGPoint = { .zero }
    }

    private let hooks: Hooks
    /// The control under the pointer, waiting for its tooltip or showing it.
    private(set) weak var anchor: Anchor?
    private(set) var isShowing = false
    private var cancelPending: (() -> Void)?
    /// When a tooltip last went because the pointer left: the next one shows at once.
    private var warmSince: Date?
    /// Clicked, scrolled or typed on: no tooltip for it until the pointer leaves it.
    private weak var quieted: Anchor?
    private var monitoring = false
    /// Where the pointer rested when things slid under it (`holdStill`).
    private var held: CGPoint?

    init(hooks: Hooks) { self.hooks = hooks }

    func entered(_ view: Anchor) {
        if let held {
            self.held = nil
            // Slid under a pointer that hasn't moved: quiet, as if clicked, until the pointer leaves.
            let pointer = hooks.pointer()
            if hypot(pointer.x - held.x, pointer.y - held.y) < 1 {
                quieted = view
                return
            }
        }
        guard view !== quieted, anchor !== view else { return }
        // Onto the next control before leaving the last: the tooltip moves over at once.
        let switching = isShowing
        cancelPending?()
        cancelPending = nil
        anchor = view
        setMonitoring(true)
        let wait = switching ? 0 : TooltipTiming.wait(now: hooks.now(), warmSince: warmSince)
        if wait == 0 {
            show(fading: false)
        } else {
            cancelPending = hooks.after(wait) { [weak self] in self?.show(fading: true) }
        }
    }

    func exited(_ view: Anchor) {
        // A pressed control can hear it was left, and entered again, with the pointer still on it,
        // as its tracking area is rebuilt (a glass button opening something beside it): it stays
        // quiet, or its tooltip would come back over what it opened (December 2026).
        if quieted === view, hooks.pointerStillOn(view) { return }
        if quieted === view { quieted = nil }
        guard anchor === view else { return }
        if isShowing { warmSince = hooks.now() }
        hide()
    }

    /// The control's words changed, such as Play to Pause: a tooltip that's up shows the new ones,
    /// or goes when there are none.
    func changed(_ view: Anchor) {
        guard anchor === view, isShowing else { return }
        show(fading: false)
    }

    /// What's around the pointer is about to slide under it (the call tray came or went,
    /// `PointerHold`): the control it lands on shows nothing until the pointer leaves it.
    func holdStill(at pointer: CGPoint) {
        held = pointer
    }

    /// A click, a scroll, a key or the window going to the back: the tooltip goes, and the next
    /// one waits its full time.
    func quiet() {
        quieted = anchor
        warmSince = nil
        hide()
    }

    private func show(fading: Bool) {
        cancelPending = nil
        guard let anchor, hooks.canShow(anchor) else {
            hide()
            return
        }
        hooks.present(anchor, fading && !isShowing)
        isShowing = true
    }

    private func hide() {
        cancelPending?()
        cancelPending = nil
        if isShowing { hooks.dismiss() }
        isShowing = false
        anchor = nil
        setMonitoring(false)
    }

    private func setMonitoring(_ on: Bool) {
        guard monitoring != on else { return }
        monitoring = on
        hooks.monitor(on)
    }
}
