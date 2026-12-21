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

        /// Runs the window until `done`, for at most ten seconds: a busy runner takes its time.
        private func settle(until done: () -> Bool) {
            let end = Date().addingTimeInterval(10)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.02))
            } while !done() && Date() < end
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
            settle { finder.chat == "forge" }
            settle { true }
            let message = try #require(window.contentView.flatMap { field("Message", in: $0) })
            try #require(window.makeFirstResponder(message))
            settle { focusedField == "Message" }
            try #require(focusedField == "Message")
            finder.open()
            settle { focusedField == "Find in this chat" }
            #expect(focusedField == "Find in this chat")
        }

        /// A row's margin mark tells Find it's built, so typing shows a match there.
        @Test func aBuiltRowIsShownAsYouType() async throws {
            let finder = ChatFinder()
            finder.show("forge")
            finder.items = {
                [
                    TranscriptItem(id: 0, content: .user("an old plan")),
                    TranscriptItem(id: 1, content: .user("the new plan")),
                ]
            }
            window.contentView = NSHostingView(
                rootView: Text("the new plan").overlay { FindMark(item: 1) }.environment(\.chatFinder, finder))
            settle { true }
            finder.open()
            finder.query = "new plan"
            finder.queryChanged()
            await finder.searched()
            // The jump waits for typing to pause, on the main actor, which `settle` holds.
            for _ in 0..<500 where finder.jump == nil {
                // sleep-ok: polls until the jump is asked for, for at most ten seconds
                try await Task.sleep(for: .milliseconds(20))
            }
            #expect(finder.jump?.itemID == 1)
            finder.jumpTaken()
            finder.query = "old plan"
            finder.queryChanged()
            await finder.searched()
            // sleep-ok: past the 300 ms a match on screen would wait, to see nothing is asked for
            try await Task.sleep(for: .milliseconds(450))
            #expect(finder.jump == nil)
        }
    }
#endif
