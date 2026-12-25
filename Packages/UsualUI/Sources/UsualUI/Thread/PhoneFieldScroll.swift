#if os(iOS)
    import SwiftUI
    import UIKit

    extension View {
        /// iPhone: the system's scroll indicator on the message box's text, shown while it
        /// scrolls and flashed once when the text first overflows.
        func phoneFieldScrollIndicator() -> some View {
            modifier(PhoneFieldScrollIndicator())
        }
    }

    private struct PhoneFieldScrollIndicator: ViewModifier {
        @State private var finder = PhoneFieldScroll()

        func body(content: Content) -> some View {
            content.background(PhoneFieldScrollAnchor(finder: finder).accessibilityHidden(true))
        }
    }

    /// Finds the `UIScrollView` behind a vertical `TextField`, from an anchor laid behind it.
    @MainActor final class PhoneFieldScroll: NSObject {
        private weak var anchor: UIView?
        private weak var scroll: UIScrollView?
        private var overflowed = false
        private var sizeObservation: NSKeyValueObservation?

        func follow(_ anchor: UIView) {
            self.anchor = anchor
            attach()
        }

        func attach() {
            guard let anchor, let root = anchor.window else { return }
            let point = anchor.convert(CGPoint(x: anchor.bounds.midX, y: anchor.bounds.midY), to: root)
            guard let found = Self.scrollView(in: root, over: point) else { return }
            if found !== scroll {
                scroll = found
                found.showsVerticalScrollIndicator = true
                found.showsHorizontalScrollIndicator = false
                sizeObservation = found.observe(\.contentSize) { [weak self] _, _ in
                    Task { @MainActor in self?.noteOverflow() }
                }
            }
            noteOverflow()
        }

        private func noteOverflow() {
            guard let scroll else { return }
            let overflows = scroll.contentSize.height > scroll.bounds.height + 1
            if overflows, !overflowed {
                overflowed = true
                scroll.flashScrollIndicators()
            } else if !overflows {
                overflowed = false
            }
        }

        /// The scroll view whose frame covers `point`, preferring one that holds a text view.
        static func scrollView(in view: UIView, over point: CGPoint) -> UIScrollView? {
            if let scroll = view as? UIScrollView, scroll.convert(scroll.bounds, to: nil).contains(point),
                scroll.bounds.height > 0, scroll.contentSize.height >= scroll.bounds.height - 1
            {
                return scroll
            }
            for child in view.subviews.reversed() {
                if let found = scrollView(in: child, over: point) { return found }
            }
            return nil
        }
    }

    /// The editor sheet's text: the system indicator, flashed once if the draft overflows.
    struct PhoneEditorScrollFlash: UIViewRepresentable {
        func makeUIView(context: Context) -> Anchor {
            Anchor()
        }

        func updateUIView(_ view: Anchor, context: Context) {
            view.flashIfNeeded()
        }

        final class Anchor: UIView {
            private var flashed = false

            override func didMoveToWindow() {
                super.didMoveToWindow()
                flashIfNeeded()
            }

            override func layoutSubviews() {
                super.layoutSubviews()
                flashIfNeeded()
            }

            override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }

            func flashIfNeeded() {
                guard !flashed, let window else { return }
                let point = convert(CGPoint(x: bounds.midX, y: bounds.midY), to: window)
                guard let scroll = PhoneFieldScroll.scrollView(in: window, over: point) else { return }
                scroll.showsVerticalScrollIndicator = true
                guard scroll.contentSize.height > scroll.bounds.height + 1 else { return }
                flashed = true
                scroll.flashScrollIndicators()
            }
        }
    }

    struct PhoneFieldScrollAnchor: UIViewRepresentable {
        let finder: PhoneFieldScroll

        func makeUIView(context: Context) -> AnchorView {
            let view = AnchorView()
            view.finder = finder
            return view
        }

        func updateUIView(_ view: AnchorView, context: Context) {
            view.finder?.attach()
        }

        final class AnchorView: UIView {
            var finder: PhoneFieldScroll?

            override func didMoveToWindow() {
                super.didMoveToWindow()
                finder?.follow(self)
            }

            override func layoutSubviews() {
                super.layoutSubviews()
                finder?.attach()
            }

            override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }
        }
    }
#endif
