#if os(macOS)
    import AppKit

    extension NSWindow {
        /// Shows a SwiftUI hosting view in a small window of our own: inside a plain content view,
        /// kept at its bounds by autoresizing, so only our code sizes the window. A hosting view as
        /// the content view lets SwiftUI resize the window during layout, even with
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

        /// A new size for a window set up by `holdHostingView`; the hosting view follows.
        public func resizeHostedContent(to size: NSSize) {
            setContentSize(size)
            if let container = contentView {
                for view in container.subviews { view.frame = container.bounds }
            }
        }
    }
#endif
