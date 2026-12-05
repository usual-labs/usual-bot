import QuartzCore
import SwiftUI

/// A ring that grows out of a working Bot's dot and fades, again and again. Core Animation runs
/// it in the render server: looping motion in SwiftUI updated the whole window on every frame, and
/// a breathing avatar kept an idle Mac app at a quarter of a core. Reduce Motion, a window nobody
/// can see (`motionPaused`) and a conversation kept out of sight leave the dot still.
struct WorkingPulse: View {
    let color: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.motionPaused) private var motionPaused
    @Environment(\.conversationSight) private var sight

    var body: some View {
        if !reduceMotion, !motionPaused, sight.isShown {
            // As big as the ring grows: SwiftUI clips the view to its frame.
            GeometryReader { proxy in
                PulseLayerView(color: color)
                    .frame(width: proxy.size.width * Self.reach, height: proxy.size.height * Self.reach)
                    .position(x: proxy.size.width / 2, y: proxy.size.height / 2)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    static let period: CFTimeInterval = 1.6
    /// How far the ring grows, as a multiple of the dot.
    static let reach: CGFloat = 2.2

    static func animation() -> CAAnimation {
        let grow = CABasicAnimation(keyPath: "transform.scale")
        grow.fromValue = 1
        grow.toValue = reach
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0.55
        fade.toValue = 0
        let group = CAAnimationGroup()
        group.animations = [grow, fade]
        group.duration = period
        group.timingFunction = CAMediaTimingFunction(name: .easeOut)
        group.repeatCount = .infinity
        group.isRemovedOnCompletion = false
        return group
    }
}

/// The layer that pulses, sized to the dot it sits behind.
@MainActor final class PulseLayer {
    let ring = CAShapeLayer()

    init() {
        ring.opacity = 0
    }

    func set(color: CGColor) {
        ring.fillColor = color
    }

    /// `bounds`: the ring's full reach, the dot in its middle.
    func layout(in bounds: CGRect) {
        let dot = CGSize(width: bounds.width / WorkingPulse.reach, height: bounds.height / WorkingPulse.reach)
        ring.frame = CGRect(
            x: bounds.midX - dot.width / 2, y: bounds.midY - dot.height / 2, width: dot.width, height: dot.height)
        ring.path = CGPath(ellipseIn: CGRect(origin: .zero, size: dot), transform: nil)
        // Starts again after a move, which drops a running animation on some layers.
        if ring.animation(forKey: "pulse") == nil { ring.add(WorkingPulse.animation(), forKey: "pulse") }
    }
}

#if os(macOS)
    import AppKit

    private struct PulseLayerView: NSViewRepresentable {
        let color: Color

        func makeNSView(context: Context) -> PulseNSView { PulseNSView() }

        func updateNSView(_ view: PulseNSView, context: Context) {
            view.pulse.set(color: NSColor(color).cgColor)
        }
    }

    final class PulseNSView: NSView {
        let pulse = PulseLayer()

        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            layer?.masksToBounds = false
            layer?.addSublayer(pulse.ring)
        }

        required init?(coder: NSCoder) { nil }

        override func layout() {
            super.layout()
            pulse.layout(in: bounds)
        }

        // The ring reaches past the dot; clicks go to what's under it.
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
#else
    import UIKit

    private struct PulseLayerView: UIViewRepresentable {
        let color: Color

        func makeUIView(context: Context) -> PulseUIView { PulseUIView() }

        func updateUIView(_ view: PulseUIView, context: Context) {
            view.pulse.set(color: UIColor(color).cgColor)
        }
    }

    final class PulseUIView: UIView {
        let pulse = PulseLayer()

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            layer.addSublayer(pulse.ring)
        }

        required init?(coder: NSCoder) { nil }

        override func layoutSubviews() {
            super.layoutSubviews()
            pulse.layout(in: bounds)
        }

        // An app back from the background has lost its layers' animations.
        override func didMoveToWindow() {
            super.didMoveToWindow()
            pulse.ring.removeAnimation(forKey: "pulse")
            if window != nil { pulse.layout(in: bounds) }
        }
    }
#endif
