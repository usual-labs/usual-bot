#if os(macOS)
    import AppKit
    import SwiftUI
    import Synchronization

    extension NSWindow {
        /// Shows a SwiftUI hosting view in a small window of our own: inside a plain content view,
        /// kept at its bounds by autoresizing, so only our code sizes the window (`WindowFit`). A
        /// hosting view as the content view lets SwiftUI resize the window during layout, even with
        /// `sizingOptions = []`; that threw from `_postWindowNeedsUpdateConstraints` and crashed
        /// the app on macOS 27.2 (known-issues.md, Mac).
        public func holdHostingView(_ view: NSView, size: NSSize) {
            let container = NSView(frame: NSRect(origin: .zero, size: size))
            container.autoresizesSubviews = true
            contentView = container
            setContentSize(size)
            view.frame = container.bounds
            view.autoresizingMask = [.width, .height]
            container.addSubview(view)
        }

        /// A new frame for a window set up by `holdHostingView`; the hosting view follows.
        public func setHostedFrame(_ frame: NSRect) {
            setFrame(frame, display: isVisible)
            if let container = contentView {
                for view in container.subviews { view.frame = container.bounds }
            }
        }
    }

    /// The smallest and largest a window's SwiftUI content can be, as SwiftUI itself works them
    /// out for a window: the content's size for no room at all and for all the room there is.
    public struct ContentExtent: Equatable, Sendable {
        public var min: CGSize
        public var max: CGSize

        public init(min: CGSize, max: CGSize) {
            self.min = min
            self.max = max
        }

        /// `size`, made no smaller than the content's least and no larger than its most: what
        /// AppKit made of a window SwiftUI gave these as its content's least and most sizes.
        public func clamp(_ size: CGSize) -> CGSize {
            CGSize(
                width: Swift.min(Swift.max(size.width, min.width), max.width),
                height: Swift.min(Swift.max(size.height, min.height), max.height))
        }
    }

    /// Sizes a small window to what its SwiftUI content allows (`FitsWindow`), from our code and
    /// never during the layout pass that reported it: a new extent is applied on the next turn of
    /// the run loop, once, and one the window already has is ignored, so it can't loop.
    ///
    /// SwiftUI may run a `Layout` off the main thread, so a report only notes the extent behind a
    /// lock, from any thread; the window is sized on the main actor, which takes the note on the
    /// scheduled turn, or at once when it asks (`flush`, `fitNow`) with no layout running.
    @MainActor
    public final class WindowFit {
        /// Sizes the window for this extent; how, and where it's anchored, is the window's own.
        public var apply: (ContentExtent) -> Void = { _ in }
        /// The extent the window was last sized for.
        public var extent: ContentExtent? { notes.withLock { $0.applied } }

        private struct Notes {
            var applied: ContentExtent?
            var pending: ContentExtent?
            var scheduled = false
        }

        private nonisolated let notes = Mutex(Notes())
        private nonisolated let schedule: @Sendable (@escaping @Sendable @MainActor () -> Void) -> Void

        public init(
            schedule: @escaping @Sendable (@escaping @Sendable @MainActor () -> Void) -> Void = { work in
                DispatchQueue.main.async { work() }
            }
        ) {
            self.schedule = schedule
        }

        /// From the content, during its layout, on whichever thread that runs: only notes the
        /// extent, and asks the main actor for a turn if none is coming.
        public nonisolated func report(_ reported: ContentExtent) {
            let new = ContentExtent(min: reported.min.roundedUp, max: reported.max.roundedUp)
            let asks = notes.withLock { notes in
                guard new != (notes.pending ?? notes.applied) else { return false }
                notes.pending = new
                guard !notes.scheduled else { return false }
                notes.scheduled = true
                return true
            }
            if asks { schedule { [weak self] in self?.flush() } }
        }

        /// Applies a reported extent that the window doesn't have yet.
        public func flush() {
            let new = notes.withLock { notes -> ContentExtent? in
                notes.scheduled = false
                guard let new = notes.pending else { return nil }
                notes.pending = nil
                guard new != notes.applied else { return nil }
                notes.applied = new
                return new
            }
            if let new { apply(new) }
        }

        /// Applies the latest extent now, even one the window had: for a window whose own size may
        /// have changed meanwhile (the panel's, with the zoom, each time it opens), with no layout
        /// running.
        public func fitNow() {
            let new = notes.withLock { notes -> ContentExtent? in
                guard let new = notes.pending ?? notes.applied else { return nil }
                notes.pending = nil
                notes.applied = new
                return new
            }
            if let new { apply(new) }
        }
    }

    extension CGSize {
        fileprivate var roundedUp: CGSize { CGSize(width: width.rounded(.up), height: height.rounded(.up)) }
    }

    /// The content fills its window as it would as the window's content view, and tells `fit`
    /// the least and most it can be each time it's laid out.
    public struct FitsWindow<Content: View>: View {
        let content: Content
        let fit: WindowFit

        public init(_ content: Content, fit: WindowFit) {
            self.content = content
            self.fit = fit
        }

        public var body: some View {
            FitsWindowLayout(fit: fit) { content }
        }
    }

    private struct FitsWindowLayout: Layout {
        let fit: WindowFit

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            subviews.first?.sizeThatFits(proposal) ?? .zero
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let content = subviews.first else { return }
            let extent = ContentExtent(min: content.sizeThatFits(.zero), max: content.sizeThatFits(.infinity))
            // Only the extent crosses: this may run off the main thread.
            fit.report(extent)
            content.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
        }
    }
#endif
