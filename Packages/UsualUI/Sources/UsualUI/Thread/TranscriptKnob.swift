#if os(macOS)
    import AppKit
    import SwiftUI

    /// A conversation's scroll knob (`ScrollKnob`), drawn and moved by AppKit. As a SwiftUI view
    /// it changed the window's view on every frame of a scroll, and after each change SwiftUI
    /// works out again what's under the pointer, through every view in the window.
    final class TranscriptKnob: NSView {
        /// Scrolls to an offset from the top of the content.
        var scroll: (CGFloat) -> Void = { _ in }
        /// A drag is a scroll by hand: the conversation stops following its end.
        var dragging: (Bool) -> Void = { _ in }
        var geometry = ScrollKnobGeometry() {
            didSet { if geometry != oldValue { place(animated: false) } }
        }

        private let capsule = CALayer()
        private var hovering = false {
            didSet { if hovering != oldValue { place(animated: true) } }
        }
        /// Where a drag started: how far down the knob was, and the pointer.
        private var drag: (progress: CGFloat, y: CGFloat)?
        private var pointerInside = false

        /// As wide as the strip that grabs it, which is wider than it draws.
        static let width: CGFloat = 14
        private static let margin: CGFloat = 4
        private static let minLength: CGFloat = 36

        init() {
            super.init(frame: .zero)
            wantsLayer = true
            layer?.addSublayer(capsule)
            addTrackingArea(
                NSTrackingArea(
                    rect: .zero, options: [.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect],
                    owner: self))
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override var isFlipped: Bool { true }

        private var isActive: Bool { hovering || drag != nil }

        /// The knob's strip in the track, or `nil` when everything fits.
        private var knob: (frame: CGRect, travel: CGFloat, progress: CGFloat)? {
            let g = geometry
            guard g.maxOffset > 1, g.visibleHeight > 0, g.contentHeight > 0 else { return nil }
            let track = max(bounds.height - Self.margin * 2, 0)
            let length = min(max(track * g.visibleHeight / g.contentHeight, Self.minLength), track)
            let travel = max(track - length, 1)
            let progress = min(max(g.offset / g.maxOffset, 0), 1)
            return (
                CGRect(x: 0, y: Self.margin + travel * progress, width: Self.width, height: length), travel, progress
            )
        }

        private func place(animated: Bool) {
            CATransaction.begin()
            if animated {
                CATransaction.setAnimationDuration(0.15)
                CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeOut))
            } else {
                CATransaction.setDisableActions(true)
            }
            if let knob {
                let width: CGFloat = isActive ? 8 : 5
                capsule.isHidden = false
                capsule.frame = CGRect(
                    x: (Self.width - width) / 2, y: knob.frame.minY, width: width, height: knob.frame.height)
                capsule.cornerRadius = width / 2
                effectiveAppearance.performAsCurrentDrawingAppearance {
                    capsule.backgroundColor = NSColor(Theme.ink).withAlphaComponent(isActive ? 0.25 : 0.06).cgColor
                }
            } else {
                capsule.isHidden = true
            }
            CATransaction.commit()
            // The knob can move under a pointer that's still.
            if pointerInside, drag == nil, let window {
                hover(at: convert(window.mouseLocationOutsideOfEventStream, from: nil))
            }
        }

        override func layout() {
            super.layout()
            place(animated: false)
        }

        override func viewDidChangeEffectiveAppearance() {
            super.viewDidChangeEffectiveAppearance()
            place(animated: false)
        }

        // MARK: Pointer

        /// Only the knob takes clicks; the rest of its track is the conversation's.
        override func hitTest(_ point: NSPoint) -> NSView? {
            guard let knob, let superview, knob.frame.contains(convert(point, from: superview)) else { return nil }
            return self
        }

        private func hover(at point: NSPoint) {
            hovering = knob?.frame.contains(point) ?? false
        }

        override func mouseEntered(with event: NSEvent) {
            pointerInside = true
            hover(at: convert(event.locationInWindow, from: nil))
        }

        override func mouseMoved(with event: NSEvent) {
            hover(at: convert(event.locationInWindow, from: nil))
        }

        override func mouseExited(with event: NSEvent) {
            pointerInside = false
            hovering = false
        }

        override func mouseDown(with event: NSEvent) {
            guard let knob else { return }
            drag = (knob.progress, event.locationInWindow.y)
            place(animated: true)
            dragging(true)
        }

        override func mouseDragged(with event: NSEvent) {
            guard let drag, let knob else { return }
            // The window's y grows upwards.
            let moved = drag.y - event.locationInWindow.y
            scroll(min(max(drag.progress + moved / knob.travel, 0), 1) * geometry.maxOffset)
        }

        override func mouseUp(with event: NSEvent) {
            guard drag != nil else { return }
            drag = nil
            place(animated: true)
            dragging(false)
        }
    }
#endif
