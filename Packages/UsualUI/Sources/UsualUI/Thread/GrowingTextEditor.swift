import CoreGraphics

/// How tall a growing text view is: as tall as its lines, from one up to `maxLines`, then it
/// scrolls. TextKit lays out `n` lines as `n` line heights with the spacing between them, not
/// after the last, and counts a trailing empty line as a line. `inset` is above the first line and
/// below the last, inside the scrolling text: as long as the spacing, so a scroll that ends on a
/// line, as typing does, shows whole lines with nothing of the next one at either edge.
struct GrowingTextHeight: Equatable {
    var lineHeight: CGFloat
    var lineSpacing: CGFloat
    var maxLines: Int
    var inset: CGFloat = 0

    /// `count` lines and the inset around them.
    func lines(_ count: Int) -> CGFloat {
        let count = max(count, 1)
        return CGFloat(count) * lineHeight + CGFloat(count - 1) * lineSpacing + 2 * inset
    }

    /// The height for text laid out `content` tall, the inset included. Rounded up to a whole
    /// point, so a fraction doesn't cut the last line's descenders.
    func height(content: CGFloat) -> CGFloat {
        min(max(content, lines(1)), lines(maxLines)).rounded(.up)
    }

    func scrolls(content: CGFloat) -> Bool { content > lines(maxLines) + 0.5 }
}

#if os(macOS)
    import AppKit
    import SwiftUI

    /// Mac: text you type that grows with its lines up to `maxLines`, then scrolls, with the app's
    /// thin knob (`ScrollKnob`) in a gutter of its own, never the system's wide scroller. It's a
    /// `TextEditor` because a `TextField` on the Mac ignores line
    /// spacing (`.lineSpacing` and `.lineHeight` both, measured December 2026). Its height is
    /// read from the editor's own layout, so the height and the wrapping can't disagree.
    struct GrowingTextEditor: View {
        let placeholder: LocalizedStringKey
        @Binding var text: String
        var fontSize: CGFloat
        var lineSpacing: CGFloat
        var maxLines: Int
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        @State private var layout = EditorLayout()

        /// The fade at the top or bottom while it scrolls: over the inset and the spacing, so it
        /// barely touches a whole line and hides a sliver of a cut one.
        private static let fade: CGFloat = 6
        /// Beside the text while it scrolls, for the knob. The knob's strip reaches `knobOverhang`
        /// past the editor, into the space beside it (the 8 pt before the Reply popover's Return), so
        /// the text keeps most of its width and the knob, 8 pt wide under the pointer, still clears it.
        private static let knobGutter: CGFloat = 7
        private static let knobOverhang: CGFloat = 6

        var body: some View {
            let size = Theme.scaled(fontSize, for: dynamicTypeSize)
            let spacing = Theme.scaled(lineSpacing, for: dynamicTypeSize)
            let metrics = GrowingTextHeight(
                lineHeight: NSLayoutManager().defaultLineHeight(for: .systemFont(ofSize: size)), lineSpacing: spacing,
                maxLines: maxLines, inset: spacing)
            let scrolls = metrics.scrolls(content: layout.contentHeight ?? 0)
            TextEditor(text: $text)
                .textInputTint()
                .scrollContentBackground(.hidden)
                // `.never`: `.hidden` still shows the system's scroller when a mouse is connected.
                .scrollIndicators(.never)
                .font(.system(size: size))
                .lineSpacing(spacing)
                .frame(height: metrics.height(content: layout.contentHeight ?? metrics.lines(1)))
                .background(EditorAnchor(layout: layout, text: text, metrics: metrics).accessibilityHidden(true))
                .padding(.trailing, scrolls ? Self.knobGutter : 0)
                .overlay(alignment: .topLeading) {
                    if text.isEmpty {
                        Text(placeholder)
                            .font(.system(size: size))
                            .foregroundStyle(Color(nsColor: .placeholderTextColor))
                            .lineLimit(1)
                            .padding(.top, metrics.inset)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
                .mask {
                    VStack(spacing: 0) {
                        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
                            .frame(height: layout.cutAbove ? Self.fade : 0)
                        Color.black
                        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
                            .frame(height: layout.cutBelow ? Self.fade : 0)
                    }
                }
                // Over the conversation's at rest: the same knob, as quiet.
                .overlay {
                    ScrollKnob(model: layout.knob, scroll: layout.scroll(to:)) { _ in }
                        .padding(.trailing, -Self.knobOverhang)
                }
                .accessibilityLabel(Text(placeholder))
        }
    }

    /// What the editor's AppKit text view reports: SwiftUI says neither how tall its text is nor
    /// where it's scrolled to.
    @Observable @MainActor final class EditorLayout {
        /// `nil` until the text view is found.
        var contentHeight: CGFloat?
        var cutAbove = false
        var cutBelow = false
        /// Its own observable object, so a scroll redraws only the knob.
        @ObservationIgnored let knob = ScrollKnobModel()
        @ObservationIgnored weak var textView: NSTextView?

        /// Scrolls to an offset from the top of the text, as the knob's drag asks.
        func scroll(to y: CGFloat) {
            guard let scrollView = textView?.enclosingScrollView else { return }
            scrollView.contentView.scroll(to: NSPoint(x: 0, y: y))
            scrollView.reflectScrolledClipView(scrollView.contentView)
        }
    }

    /// Behind the editor, as large as it: finds the text view over it and follows its layout.
    private struct EditorAnchor: NSViewRepresentable {
        let layout: EditorLayout
        /// Passed so a change SwiftUI makes to the text, which AppKit doesn't announce, measures again.
        let text: String
        let metrics: GrowingTextHeight

        func makeNSView(context: Context) -> AnchorView {
            let view = AnchorView()
            view.layout = layout
            return view
        }

        func updateNSView(_ view: AnchorView, context: Context) {
            view.metrics = metrics
            // After SwiftUI has handed the text to the editor.
            Task { @MainActor in view.measure() }
        }

        final class AnchorView: NSView {
            var layout: EditorLayout?
            var metrics: GrowingTextHeight?
            private weak var textView: NSTextView?

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                Task { @MainActor in self.attach() }
            }

            override func setFrameSize(_ size: NSSize) {
                super.setFrameSize(size)
                if textView == nil { attach() } else { measure() }
            }

            /// Clicks are the editor's.
            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            private func attach() {
                guard textView == nil, let window, let root = window.contentView else { return }
                let mine = convert(bounds, to: nil)
                guard let found = Self.textView(in: root, over: NSPoint(x: mine.midX, y: mine.midY)) else { return }
                textView = found
                layout?.textView = found
                fit(found)
                // As the field it replaces: straight quotes and dashes, Writing Tools only in a panel.
                found.isAutomaticQuoteSubstitutionEnabled = false
                found.isAutomaticDashSubstitutionEnabled = false
                found.writingToolsBehavior = .limited
                found.postsFrameChangedNotifications = true
                let clip = found.enclosingScrollView?.contentView
                clip?.postsBoundsChangedNotifications = true
                let center = NotificationCenter.default
                center.addObserver(
                    self, selector: #selector(changed), name: NSText.didChangeNotification, object: found)
                center.addObserver(
                    self, selector: #selector(changed), name: NSView.frameDidChangeNotification, object: found)
                if let clip {
                    center.addObserver(
                        self, selector: #selector(changed), name: NSView.boundsDidChangeNotification, object: clip)
                    center.addObserver(
                        self, selector: #selector(resized), name: NSView.frameDidChangeNotification, object: clip)
                    clip.postsFrameChangedNotifications = true
                }
                measure()
            }

            /// The editor's text view whose scroll view covers `point`, in window coordinates.
            private static func textView(in view: NSView, over point: NSPoint) -> NSTextView? {
                if let scroll = view as? NSScrollView, let text = scroll.documentView as? NSTextView,
                    !text.isFieldEditor,
                    scroll.convert(scroll.bounds, to: nil).contains(point)
                {
                    return text
                }
                for child in view.subviews {
                    if let found = textView(in: child, over: point) { return found }
                }
                return nil
            }

            @objc private func changed(_ notification: Notification) { measure() }

            /// The editor grew or shrank: text that now fits starts at its top, and the caret's line
            /// stays in sight in text that doesn't.
            @objc private func resized(_ notification: Notification) {
                guard let textView, let clip = textView.enclosingScrollView?.contentView else { return }
                if textView.frame.height <= clip.bounds.height + 0.5 {
                    if clip.bounds.minY != 0 { clip.scroll(to: .zero) }
                } else {
                    textView.scrollRangeToVisible(textView.selectedRange())
                }
                measure()
            }

            /// Text from the editor's leading edge, as a text field's, and the inset above and below.
            private func fit(_ textView: NSTextView) {
                let inset = NSSize(width: 0, height: metrics?.inset ?? 0)
                if textView.textContainerInset != inset { textView.textContainerInset = inset }
                if textView.textContainer?.lineFragmentPadding != 0 { textView.textContainer?.lineFragmentPadding = 0 }
                // The knob in its place; the system's, whatever the pointing device, never.
                if textView.enclosingScrollView?.hasVerticalScroller == true {
                    textView.enclosingScrollView?.hasVerticalScroller = false
                }
            }

            func measure() {
                // Not found yet: look again on each change, not only on a resize that may never come.
                if textView == nil { attach() }
                guard let layout, let textView, let manager = textView.textLayoutManager else { return }
                // SwiftUI may set them back as it updates the editor.
                fit(textView)
                manager.ensureLayout(for: manager.documentRange)
                let content = manager.usageBoundsForTextContainer.height + 2 * textView.textContainerInset.height
                if layout.contentHeight != content { layout.contentHeight = content }
                let clip = textView.enclosingScrollView?.contentView.bounds ?? .zero
                let scrolls = metrics?.scrolls(content: content) ?? false
                let above = scrolls && clip.minY > 0.5
                let below = scrolls && clip.maxY < textView.frame.height - 0.5
                if layout.cutAbove != above { layout.cutAbove = above }
                if layout.cutBelow != below { layout.cutBelow = below }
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
