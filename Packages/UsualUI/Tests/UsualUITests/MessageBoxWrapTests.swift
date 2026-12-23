#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: text that takes more than one line gets the box's whole width, with the buttons on a
    /// row below it, however it arrived (December 2026: a paste into an empty box kept the one-line
    /// layout, stretched tall).
    @MainActor struct MessageBoxWrapTests {
        @Observable final class Draft {
            var conversation: Contact.ID = "forge"
            var texts: [Contact.ID: String] = [:]
            var attachments: [HermesKit.Attachment] = []
            var text: String {
                get { texts[conversation, default: ""] }
                set { texts[conversation] = newValue }
            }
        }

        private let draft = Draft()
        private let window = FocusWindow.make(width: 500, height: 400)
        private static let width: CGFloat = 500

        /// Made up, several paragraphs: wraps at any width the box has here.
        static let long = """
            The build on the staging box failed again after the cache was cleared, and the log \
            points at the same step as yesterday.

            Could you look at which package changed its version since Monday, and whether the \
            lock file was updated with it?

            If it was, pin it back and run the build once more before the release goes out.
            """

        /// `chat`: a chat's box, with `+`, Queue and the long-paste card rules, as in his window.
        private func withBox(chat: Bool = false, _ test: (NSTextView) throws -> Void) throws {
            let editor = try KeyWindow.focusField(in: window, showing: BoxHost(draft: draft, chat: chat))
            settle()
            try test(editor)
        }

        /// Swaps the conversation as the pane does: the same box, the next conversation's text.
        private struct BoxHost: View {
            @Bindable var draft: Draft
            let chat: Bool
            var body: some View {
                MessageBox(
                    conversation: draft.conversation, text: $draft.text, placeholder: "Message", isRunning: false,
                    canSend: true, stopLabel: "Stop",
                    attaching: chat
                        ? AttachmentSending(
                            attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                            send: { _, _ in true })
                        : nil,
                    queue: chat ? { _ in } : nil, send: { _ in }, stop: {}
                )
                // Frames land where they're going at once, for the test to read.
                .transaction { $0.disablesAnimations = true }
            }
        }

        /// Layout passes only: what a change lands in before you see it. Not the run loop, which
        /// starts other tests on the main actor inside this one.
        private func settle() {
            for _ in 0..<4 { window.contentView?.layoutSubtreeIfNeeded() }
        }

        private var field: NSTextField? { window.contentView.flatMap(Self.field(in:)) }

        private static func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        /// The text has the box's whole width (less the box's and the text's own padding) only in
        /// the expanded layout; beside the buttons it's 60 pt or more narrower.
        private var isExpanded: Bool { (field?.frame.width ?? 0) > Self.width - 50 }

        private var isTall: Bool { (field?.frame.height ?? 0) > 40 }

        private func pasteboard(_ string: String) -> NSPasteboard {
            let board = NSPasteboard(name: NSPasteboard.Name("MessageBoxWrapTests-" + UUID().uuidString))
            board.clearContents()
            board.setString(string, forType: .string)
            return board
        }

        // Paste, Edit ▸ Paste, right-click ▸ Paste and a drop all read the text from a pasteboard
        // this way (`paste:` reads the general one; a private one leaves the Mac's clipboard alone).
        @Test func aPasteIntoAnEmptyBoxExpandsIt() throws {
            try withBox { editor in
                #expect(editor.readSelection(from: pasteboard(Self.long)))
                settle()
                #expect(draft.text == Self.long)
                #expect(isTall)
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// Pastes of every shape, all made up: what sets the layout is that the text takes more
        /// than a line, not its length, its paragraphs, its first line or its last.
        nonisolated static let shapes: [String] = {
            let sentence = "The build on the staging box failed again after the cache was cleared today. "
            let paragraph = String(repeating: sentence, count: 6)
            return [
                // Just over the box's eight lines, and well over.
                String(repeating: sentence, count: 7),
                String(repeating: paragraph + "\n\n", count: 3),
                // One long paragraph against several; that paragraph without its first sentence.
                String(repeating: sentence, count: 14),
                String(String(repeating: sentence, count: 14).dropFirst(sentence.count)),
                // A short first line, and a first line that wraps.
                "Hi,\n\n" + paragraph,
                paragraph + "\nThanks",
                // A trailing newline.
                paragraph + "\n",
                // Two lines, short ones.
                "First line\nSecond line",
                // Just under the long-paste card's 3,000 characters.
                String(repeating: sentence, count: 37),
            ]
        }()

        @Test(arguments: [false, true], Self.shapes.indices)
        func aPasteOfAnyShapeExpandsTheBox(chat: Bool, shape: Int) throws {
            let text = Self.shapes[shape]
            try #require(!PastedText.isLong(text))
            try withBox(chat: chat) { editor in
                #expect(editor.readSelection(from: pasteboard(text)))
                settle()
                #expect(draft.text == text)
                #expect(isExpanded, "\(text.count) characters: \(field?.frame ?? .zero)")
            }
        }

        /// A paste past the card's limit becomes a file, and the box stays empty and one line.
        @Test func aLongPasteLeavesTheBoxOnOneLine() throws {
            let sentence = "The build on the staging box failed again after the cache was cleared today. "
            try withBox(chat: true) { editor in
                #expect(editor.readSelection(from: pasteboard(String(repeating: sentence, count: 60))))
                settle()
                #expect(draft.text.isEmpty)
                #expect(draft.attachments.count == 1)
                #expect(!isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// Paste and Match Style.
        @Test func aPasteAsPlainTextIntoAnEmptyBoxExpandsIt() throws {
            try withBox { editor in
                #expect(editor.readSelection(from: pasteboard(Self.long), type: .string))
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// The Mac's dictation and input methods.
        @Test func insertedTextExpandsAnEmptyBox() throws {
            try withBox { editor in
                editor.insertText(Self.long, replacementRange: editor.selectedRange())
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        @Test func typingUntilItWrapsExpandsTheBox() throws {
            try withBox { editor in
                for word in Self.long.prefix(160).split(separator: " ", omittingEmptySubsequences: false) {
                    editor.insertText(String(word) + " ", replacementRange: editor.selectedRange())
                    settle()
                }
                #expect(isTall)
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// What the app puts in: a needs-you answer, a quote, an edit, a draft from another device.
        @Test func aDraftTheAppPutsInExpandsAnEmptyBox() throws {
            try withBox { _ in
                draft.text = Self.long
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// Switching to a conversation whose saved draft is long, and back to a short one.
        @Test func eachConversationDecidesForItself() throws {
            draft.texts["long"] = Self.long
            draft.texts["short"] = "Hi"
            try withBox { _ in
                draft.conversation = "long"
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
                draft.conversation = "short"
                settle()
                #expect(!isExpanded, "\(field?.frame ?? .zero)")
                draft.conversation = "long"
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// Once expanded, the box stays so until it's empty: deleting back to one line, or a
        /// line that fits the wider row, doesn't put the buttons back beside it.
        @Test func anExpandedBoxStaysSoUntilItsEmpty() throws {
            try withBox { editor in
                editor.insertText(Self.long, replacementRange: editor.selectedRange())
                settle()
                try #require(isExpanded)
                // Longer than the one row holds, shorter than the expanded one.
                editor.selectAll(nil)
                editor.insertText(String(repeating: "word ", count: 17), replacementRange: editor.selectedRange())
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
                editor.selectAll(nil)
                editor.insertText("Hi", replacementRange: editor.selectedRange())
                settle()
                #expect(isExpanded, "\(field?.frame ?? .zero)")
                editor.selectAll(nil)
                editor.delete(nil)
                settle()
                #expect(draft.text.isEmpty)
                #expect(!isExpanded, "\(field?.frame ?? .zero)")
            }
        }

        /// Cutting most of the text leaves no blank band above the buttons: the field is as tall
        /// as what's left in it.
        @Test func theFieldFitsWhatsLeftAfterACut() throws {
            try withBox { editor in
                editor.insertText(Self.long, replacementRange: editor.selectedRange())
                settle()
                let full = try #require(field?.frame.height)
                editor.selectAll(nil)
                editor.insertText("One\nTwo\nThree", replacementRange: editor.selectedRange())
                settle()
                let three = try #require(field?.frame.height)
                #expect(isExpanded)
                #expect(three < full)
                // Three lines of 19 pt: no room left over for the eight it had.
                #expect(abs(three - 3 * 19) < 2, "\(three)")
            }
        }

        @Test func aShortTextStaysOnTheOneLine() throws {
            try withBox { editor in
                try #require(!isExpanded)
                editor.insertText("Hi there", replacementRange: editor.selectedRange())
                settle()
                #expect(!isExpanded, "\(field?.frame ?? .zero)")
                #expect(!isTall)
            }
        }
    }
#endif
