#if os(macOS)
    import AppKit
    import SwiftUI

    /// Mac: the editor panel's text, a `TextEditor` built like `GrowingTextEditor`: no system
    /// scroller, 15 pt lines 21 pt apart, and the app's knob.
    struct DraftEditorText: View {
        @Binding var text: String
        @Binding var selection: TextSelection?
        var close: () -> Void
        @State private var layout = EditorLayout()
        @FocusState private var focused: Bool

        var body: some View {
            TextEditor(text: $text, selection: $selection)
                .textInputTint()
                .scrollContentBackground(.hidden)
                .scrollIndicators(.never)
                .font(.system(size: Theme.messageSize))
                .lineSpacing(Theme.typedLineSpacing)
                .focused($focused)
                .onKeyPress(.escape) {
                    close()
                    return .handled
                }
                .background(DraftEditorAnchor(layout: layout, text: text).accessibilityHidden(true))
                .overlay {
                    ScrollKnob(model: layout.knob, scroll: layout.scroll(to:)) { _ in }
                }
                .onAppear { focused = true }
        }
    }

    /// Finds the panel's text view and hides the system scroller.
    private struct DraftEditorAnchor: NSViewRepresentable {
        let layout: EditorLayout
        let text: String

        func makeNSView(context: Context) -> AnchorView {
            let view = AnchorView()
            view.layout = layout
            return view
        }

        func updateNSView(_ view: AnchorView, context: Context) {
            Task { @MainActor in view.measure() }
        }

        final class AnchorView: NSView {
            var layout: EditorLayout?
            private weak var textView: NSTextView?

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                Task { @MainActor in self.attach() }
            }

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            private func attach() {
                guard textView == nil, let window, let root = window.contentView else { return }
                let mine = convert(bounds, to: nil)
                guard let found = Self.textView(in: root, over: NSPoint(x: mine.midX, y: mine.midY)) else { return }
                textView = found
                layout?.textView = found
                found.enclosingScrollView?.hasVerticalScroller = false
                found.enclosingScrollView?.hasHorizontalScroller = false
                let clip = found.enclosingScrollView?.contentView
                clip?.postsBoundsChangedNotifications = true
                if let clip {
                    NotificationCenter.default.addObserver(
                        self, selector: #selector(changed), name: NSView.boundsDidChangeNotification, object: clip)
                }
                measure()
            }

            private static func textView(in view: NSView, over point: NSPoint) -> NSTextView? {
                if let scroll = view as? NSScrollView, let text = scroll.documentView as? NSTextView,
                    !text.isFieldEditor, scroll.convert(scroll.bounds, to: nil).contains(point)
                {
                    return text
                }
                for child in view.subviews {
                    if let found = textView(in: child, over: point) { return found }
                }
                return nil
            }

            @objc private func changed(_ notification: Notification) { measure() }

            func measure() {
                if textView == nil { attach() }
                guard let layout, let textView else { return }
                textView.enclosingScrollView?.hasVerticalScroller = false
                let clip = textView.enclosingScrollView?.contentView.bounds ?? .zero
                var geometry = ScrollKnobGeometry()
                geometry.contentHeight = textView.frame.height
                geometry.visibleHeight = clip.height
                geometry.offset = clip.minY
                if layout.knob.geometry != geometry { layout.knob.geometry = geometry }
            }

            deinit { NotificationCenter.default.removeObserver(self) }
        }
    }
#endif
