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
                guard let field = MacTextField.field(over: self) else { return }
                // `currentEditor()` commits marked text. The window's first responder is the
                // editor while this field is being typed in, as `fieldScrollKnob` reads it.
                guard let editor = field.window?.firstResponder as? NSTextView,
                    let clip = editor.superview as? NSClipView,
                    clip.convert(clip.bounds, to: nil).intersects(convert(bounds, to: nil))
                else { return }
                if editor.hasMarkedText() { return }
                // After the marked-text guard, the editor's own layout is safe to read. Count
                // lines there too: the editor's bounds can still be the clip's height.
                // Never touch `layoutManager` while TextKit 2 is on: that switches it for good.
                let lines = Self.drawnLines(of: editor)
                guard lines.count > 8 else { return }
                if clip !== self.clip {
                    self.clip = clip
                    clip.postsFrameChangedNotifications = true
                    NotificationCenter.default.addObserver(
                        self, selector: #selector(clipChanged), name: NSView.frameDidChangeNotification,
                        object: clip)
                }
                // The clip's bottom sits on the eighth line's bottom, which is the ninth's top.
                let eighth = editor.convert(lines[7], to: clip)
                let delta = eighth.maxY - clip.bounds.maxY
                if abs(delta) > 0.5 {
                    var frame = clip.frame
                    frame.size.height += delta
                    clip.frame = frame
                }
            }

            @objc private func clipChanged(_ notification: Notification) { fit() }

            deinit { NotificationCenter.default.removeObserver(self) }

            /// Line fragments this editor draws, in its own coordinates.
            private static func drawnLines(of editor: NSTextView) -> [CGRect] {
                if let manager = editor.textLayoutManager {
                    manager.ensureLayout(for: manager.documentRange)
                    var lines: [CGRect] = []
                    manager.enumerateTextLayoutFragments(
                        from: manager.documentRange.location, options: [.ensuresLayout]
                    ) { fragment in
                        for line in fragment.textLineFragments {
                            let box = line.typographicBounds
                            lines.append(
                                CGRect(
                                    x: fragment.layoutFragmentFrame.minX + box.minX,
                                    y: fragment.layoutFragmentFrame.minY + box.minY,
                                    width: box.width, height: box.height))
                        }
                        return true
                    }
                    return lines
                }
                guard let layout = editor.layoutManager, let container = editor.textContainer else {
                    return []
                }
                layout.ensureLayout(for: container)
                guard layout.numberOfGlyphs > 0 else { return [] }
                var lines: [CGRect] = []
                var index = 0
                while index < layout.numberOfGlyphs {
                    var range = NSRange()
                    lines.append(layout.lineFragmentRect(forGlyphAt: index, effectiveRange: &range))
                    index = NSMaxRange(range)
                    if range.length == 0 { break }
                }
                return lines
            }
        }
    }
#endif
