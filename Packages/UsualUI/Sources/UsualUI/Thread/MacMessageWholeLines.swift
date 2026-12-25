#if os(macOS)
    import AppKit
    import SwiftUI

    extension View {
        /// Mac: past eight lines the field shows eight whole lines, with none of a ninth at
        /// either edge. Wrapping lines are shorter than lines broken by Return, so the eight-line
        /// clip AppKit lays over the field can otherwise show a strip of the next wrapped line.
        func macMessageWholeLines() -> some View {
            modifier(MacMessageWholeLines())
        }
    }

    private struct MacMessageWholeLines: ViewModifier {
        func body(content: Content) -> some View {
            content.background(WholeLinesAnchor().accessibilityHidden(true))
        }
    }

    /// Behind the field, as large as it: finds the field and, while it scrolls, the clip AppKit
    /// lays over it, and keeps that clip eight whole lines tall.
    private struct WholeLinesAnchor: NSViewRepresentable {
        func makeNSView(context: Context) -> AnchorView { AnchorView() }

        func updateNSView(_ view: AnchorView, context: Context) {
            view.fit()
        }

        final class AnchorView: NSView {
            private var responder: NSKeyValueObservation?
            private weak var clip: NSClipView?

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                responder = window?.observe(\.firstResponder) { [weak self] _, _ in
                    MainActor.assumeIsolated { self?.fit() }
                }
                fit()
            }

            override func setFrameSize(_ size: NSSize) {
                super.setFrameSize(size)
                fit()
            }

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            func fit() {
                guard let field = Self.field(over: self) else { return }
                guard let editor = field.currentEditor() as? NSTextView,
                    let clip = editor.superview as? NSClipView,
                    clip.convert(clip.bounds, to: nil).intersects(convert(bounds, to: nil))
                else { return }
                if clip !== self.clip {
                    self.clip = clip
                    clip.postsFrameChangedNotifications = true
                    NotificationCenter.default.addObserver(
                        self, selector: #selector(clipChanged), name: NSView.frameDidChangeNotification,
                        object: clip)
                    NotificationCenter.default.addObserver(
                        self, selector: #selector(clipChanged), name: NSText.didChangeNotification,
                        object: editor)
                }
                guard let layout = editor.layoutManager, let container = editor.textContainer else { return }
                layout.ensureLayout(for: container)
                var lines = 0
                var lineHeight: CGFloat = 0
                var index = 0
                let glyphs = layout.numberOfGlyphs
                while index < glyphs {
                    var range = NSRange()
                    let rect = layout.lineFragmentRect(forGlyphAt: index, effectiveRange: &range)
                    if lines == 0 { lineHeight = rect.height }
                    lines += 1
                    index = NSMaxRange(range)
                }
                guard lines > 8, lineHeight > 0 else { return }
                let cap = GrowingTextHeight(lineHeight: lineHeight, lineSpacing: 0, maxLines: 8).lines(8)
                if abs(clip.frame.height - cap) > 0.5 {
                    var frame = clip.frame
                    frame.size.height = cap
                    clip.frame = frame
                }
            }

            @objc private func clipChanged(_ notification: Notification) { fit() }

            deinit { NotificationCenter.default.removeObserver(self) }

            /// The editable text field whose frame covers this anchor's centre.
            private static func field(over anchor: NSView) -> NSTextField? {
                guard let root = anchor.window?.contentView else { return nil }
                let point = anchor.convert(NSPoint(x: anchor.bounds.midX, y: anchor.bounds.midY), to: nil)
                return field(in: root, over: point)
            }

            private static func field(in view: NSView, over point: NSPoint) -> NSTextField? {
                if let field = view as? NSTextField, field.isEditable,
                    field.convert(field.bounds, to: nil).contains(point)
                {
                    return field
                }
                for child in view.subviews {
                    if let found = field(in: child, over: point) { return found }
                }
                return nil
            }
        }
    }
#endif
