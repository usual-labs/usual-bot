#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: past eight lines the message box is eight whole lines tall, so a ninth does not
    /// show as a strip at the edge.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MessageBoxWholeLineTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
            var quotes: [QuotedMessage] = []
        }

        private let draft = Draft()
        private let window = FocusWindow.make(width: 760, height: 400, style: [.borderless])

        private struct BoxHost: View {
            @Bindable var draft: Draft
            var body: some View {
                MessageBox(
                    conversation: "atlas", text: $draft.text, placeholder: "Message", isRunning: false,
                    canSend: true, stopLabel: "Stop",
                    attaching: AttachmentSending(
                        attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                        send: { _, _ in true }),
                    quotes: $draft.quotes, startCall: {}, send: { _ in }, stop: {},
                    now: { Date(timeIntervalSinceReferenceDate: 0) }
                )
                .transaction { $0.disablesAnimations = true }
                .frame(width: 600)
            }
        }

        private func settle() {
            for _ in 0..<4 { window.contentView?.layoutSubtreeIfNeeded() }
        }

        private func field() -> NSTextField? { window.contentView.flatMap(Self.field(in:)) }

        private static func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        /// Line fragments that meet the field's visible bounds, and whether the eighth is whole
        /// and the ninth fully out.
        private func linesInView(in editor: NSTextView, field: NSTextField) -> (
            shown: Int, eighthWhole: Bool, ninthVisible: Bool
        ) {
            guard let layout = editor.layoutManager, let container = editor.textContainer else {
                return (0, false, false)
            }
            layout.ensureLayout(for: container)
            // The clip AppKit lays over the field is what you see; the field's own bounds can be
            // shorter than that clip.
            let visible: NSRect
            if let clip = editor.superview as? NSClipView {
                visible = editor.convert(clip.bounds, from: clip)
            } else {
                visible = editor.convert(field.bounds, from: field)
            }
            var fragments: [NSRect] = []
            var index = 0
            let glyphs = layout.numberOfGlyphs
            while index < glyphs {
                var range = NSRange()
                fragments.append(layout.lineFragmentRect(forGlyphAt: index, effectiveRange: &range))
                index = NSMaxRange(range)
            }
            let shown = fragments.filter { $0.intersects(visible) }.count
            let eighthWhole =
                fragments.count >= 8 && visible.contains(fragments[7].insetBy(dx: 0, dy: 0.5))
            let ninthVisible = fragments.count >= 9 && fragments[8].intersects(visible)
            return (shown, eighthWhole, ninthVisible)
        }

        private func showStart(of text: String) throws -> (NSTextView, NSTextField) {
            draft.text = text
            let editor = try KeyWindow.focusField(in: window, showing: BoxHost(draft: draft))
            settle()
            let field = try #require(field())
            editor.setSelectedRange(NSRange(location: 0, length: 0))
            editor.scrollRangeToVisible(NSRange(location: 0, length: 0))
            settle()
            return (editor, field)
        }

        @Test func aLongWrappingDraftShowsEightWholeLines() throws {
            let text = (1...180).map { String(format: "word%02d", $0) }.joined(separator: " ")
            let (editor, field) = try showStart(of: text)
            let lines = linesInView(in: editor, field: field)
            #expect(lines.shown == 8, "visible lines \(lines.shown), field \(field.frame)")
            #expect(lines.eighthWhole, "the eighth line is cut, field \(field.frame)")
            #expect(!lines.ninthVisible, "a ninth line shows, field \(field.frame)")
        }

        @Test func twelveLinesShowEightWholeLines() throws {
            let text = (1...12).map { "gyp line \(String(format: "%02d", $0)) q" }.joined(separator: "\n")
            let (editor, field) = try showStart(of: text)
            let lines = linesInView(in: editor, field: field)
            #expect(lines.shown == 8, "visible lines \(lines.shown), field \(field.frame)")
            #expect(!lines.ninthVisible, "a ninth line shows, field \(field.frame)")
        }

        /// GrowingTextHeight's cap: nine or more lines stay eight whole lines tall.
        @Test func nineOrMoreLinesAreEightWholeLines() {
            let wrap = GrowingTextHeight(lineHeight: 18, lineSpacing: 0, maxLines: 8)
            #expect(wrap.height(content: 9 * 18) == wrap.lines(8))
            #expect(wrap.height(content: 12 * 18) == wrap.lines(8))
            let newlines = GrowingTextHeight(lineHeight: 19, lineSpacing: 0, maxLines: 8)
            #expect(newlines.height(content: 9 * 19) == newlines.lines(8))
            #expect(newlines.height(content: 12 * 19) == newlines.lines(8))
        }
    }
#endif
