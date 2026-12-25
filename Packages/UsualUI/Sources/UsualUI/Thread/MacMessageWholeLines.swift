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
                // `currentEditor()` commits marked text. The window's first responder is the
                // editor while this field is being typed in, as `fieldScrollKnob` reads it.
                guard let editor = field.window?.firstResponder as? NSTextView,
                    let clip = editor.superview as? NSClipView,
                    clip.convert(clip.bounds, to: nil).intersects(convert(bounds, to: nil))
                else { return }
                if editor.hasMarkedText() { return }
                // The field editor's layout manager and its `string` commit marked text, so the
                // line height is measured on a text view of our own, and the line count from how
                // tall the editor already is.
                guard let font = editor.font ?? field.font else { return }
                let lineHeight = Self.lineHeight(font: font, width: field.bounds.width)
                guard lineHeight > 0 else { return }
                let lines = Int((editor.bounds.height / lineHeight).rounded())
                guard lines > 8 else { return }
                if clip !== self.clip {
                    self.clip = clip
                    clip.postsFrameChangedNotifications = true
                    NotificationCenter.default.addObserver(
                        self, selector: #selector(clipChanged), name: NSView.frameDidChangeNotification,
                        object: clip)
                }
                // The clip sits 3 pt past the field on each side, so eight lines need that inset
                // as well as the line heights; without it the eighth line is cut.
                let cap = GrowingTextHeight(lineHeight: lineHeight, lineSpacing: 0, maxLines: 8, inset: 3)
                    .lines(8)
                if abs(clip.frame.height - cap) > 0.5 {
                    var frame = clip.frame
                    frame.size.height = cap
                    clip.frame = frame
                }
            }

            @objc private func clipChanged(_ notification: Notification) { fit() }

            deinit { NotificationCenter.default.removeObserver(self) }

            /// Height of one line of `font`, measured off the field editor so composition stays put.
            private static func lineHeight(font: NSFont, width: CGFloat) -> CGFloat {
                let storage = NSTextStorage(string: "Mg", attributes: [.font: font])
                let layout = NSLayoutManager()
                let container = NSTextContainer(
                    size: NSSize(width: max(width, 1), height: .greatestFiniteMagnitude))
                container.lineFragmentPadding = 0
                layout.addTextContainer(container)
                storage.addLayoutManager(layout)
                layout.ensureLayout(for: container)
                return layout.lineFragmentRect(forGlyphAt: 0, effectiveRange: nil).height
            }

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
