#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// ⌘F puts the keyboard in the find bar's field, also when the message box had it.
    @MainActor
    struct FindFocusTests {
        private struct Pane: View {
            let finder: ChatFinder
            @State private var message = "a draft"

            var body: some View {
                VStack {
                    Color.clear.frame(height: 300)
                    TextField("Message", text: $message)
                }
                .chatFinding(
                    finder, chat: "forge", isRoom: false, items: { [TranscriptItem(id: 0, content: .user("hello"))] },
                    hasAll: { true })
            }
        }

        private let window = FocusWindow.make(width: 500, height: 400)

        private func settle() {
            for _ in 0..<10 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.02))
            }
        }

        /// The text field the keyboard is in, by its placeholder.
        private var focusedField: String? {
            guard let editor = window.firstResponder as? NSTextView, let field = editor.delegate as? NSTextField
            else { return nil }
            return field.placeholderString
        }

        private func field(_ placeholder: String, in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.placeholderString == placeholder { return field }
            return view.subviews.lazy.compactMap { field(placeholder, in: $0) }.first
        }

        @Test func findTakesTheKeyboardFromTheMessageBoxAtOnce() throws {
            let finder = ChatFinder()
            window.contentView = NSHostingView(rootView: Pane(finder: finder))
            // The pane settles first: `.chatFinding` shows the chat a turn later, which can build
            // the message box again and drop a field focused before it.
            settle()
            let message = try #require(window.contentView.flatMap { field("Message", in: $0) })
            try #require(window.makeFirstResponder(message))
            settle()
            try #require(focusedField == "Message")
            finder.open()
            settle()
            #expect(focusedField == "Find in this chat")
        }
    }
#endif
