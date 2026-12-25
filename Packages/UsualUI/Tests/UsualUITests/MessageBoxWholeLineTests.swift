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

        /// The clip AppKit lays over the field, which is what scrolls past eight lines.
        private func clip(of editor: NSTextView) throws -> NSClipView {
            try #require(editor.superview as? NSClipView)
        }

        /// Eight line heights and the clip's 3 pt inset on each side.
        private func eightLineCap() -> CGFloat {
            GrowingTextHeight(lineHeight: 18, lineSpacing: 0, maxLines: 8, inset: 3).lines(8)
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
            let (editor, _) = try showStart(of: text)
            let clip = try clip(of: editor)
            #expect(abs(clip.frame.height - eightLineCap()) < 0.5, "clip \(clip.frame)")
        }

        @Test func twelveLinesShowEightWholeLines() throws {
            let text = (1...12).map { "gyp line \(String(format: "%02d", $0)) q" }.joined(separator: "\n")
            let (editor, _) = try showStart(of: text)
            let clip = try clip(of: editor)
            #expect(abs(clip.frame.height - eightLineCap()) < 0.5, "clip \(clip.frame)")
        }

        /// GrowingTextHeight's cap: nine or more lines stay eight whole lines tall, plus the inset.
        @Test func nineOrMoreLinesAreEightWholeLines() {
            let wrap = GrowingTextHeight(lineHeight: 18, lineSpacing: 0, maxLines: 8, inset: 3)
            #expect(wrap.lines(8) == 150)
            #expect(wrap.height(content: 9 * 18) == wrap.lines(8))
            #expect(wrap.height(content: 12 * 18) == wrap.lines(8))
        }
    }
#endif
