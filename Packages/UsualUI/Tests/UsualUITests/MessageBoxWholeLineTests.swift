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
            var size: DynamicTypeSize = .large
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
                .environment(\.dynamicTypeSize, size)
                .environment(\.windowZoom, size)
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

        private func showStart(of text: String, size: DynamicTypeSize = .large) throws -> (NSTextView, NSTextField) {
            draft.text = text
            let editor = try KeyWindow.focusField(in: window, showing: BoxHost(draft: draft, size: size))
            settle()
            let field = try #require(field())
            editor.setSelectedRange(NSRange(location: 0, length: 0))
            editor.scrollRangeToVisible(NSRange(location: 0, length: 0))
            settle()
            return (editor, field)
        }

        /// Line fragments the editor draws, in the editor's coordinates. TextKit 2 only: reading
        /// `layoutManager` would switch a TextKit 2 editor to TextKit 1.
        private func drawnLines(of editor: NSTextView) throws -> [CGRect] {
            let manager = try #require(editor.textLayoutManager)
            #expect(editor.textLayoutManager != nil)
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

        /// The clip's bottom sits on the eighth line's bottom and the ninth's top, within 0.5 pt.
        private func expectEightWholeLines(_ editor: NSTextView, clip: NSClipView) throws {
            let lines = try drawnLines(of: editor)
            try #require(lines.count >= 9, "\(lines.count) lines")
            let eighth = editor.convert(lines[7], to: clip)
            let ninth = editor.convert(lines[8], to: clip)
            #expect(abs(clip.bounds.maxY - eighth.maxY) < 0.5, "clip \(clip.bounds) eighth \(eighth) ninth \(ninth)")
            #expect(abs(clip.bounds.maxY - ninth.minY) < 0.5, "clip \(clip.bounds) eighth \(eighth) ninth \(ninth)")
        }

        @Test(arguments: [DynamicTypeSize.large, .xxxLarge])
        func aLongWrappingDraftShowsEightWholeLines(size: DynamicTypeSize) throws {
            let text = (1...180).map { String(format: "word%02d", $0) }.joined(separator: " ")
            let (editor, _) = try showStart(of: text, size: size)
            let clip = try clip(of: editor)
            try expectEightWholeLines(editor, clip: clip)
        }

        @Test(arguments: [DynamicTypeSize.large, .xxxLarge])
        func twelveLinesShowEightWholeLines(size: DynamicTypeSize) throws {
            let text = (1...12).map { "gyp line \(String(format: "%02d", $0)) q" }.joined(separator: "\n")
            let (editor, _) = try showStart(of: text, size: size)
            let clip = try clip(of: editor)
            try expectEightWholeLines(editor, clip: clip)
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
