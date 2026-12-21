#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The viewer takes the keyboard while it's up and gives it back on close, however it closes.
    @MainActor struct PictureResponderTests {
        private struct Draft: View {
            @State private var text = "Hello"
            var body: some View { TextField("Message", text: $text) }
        }

        /// A field with the keyboard and a draft, the cursor at its end.
        private func typing() throws -> (NSWindow, NSView) {
            let window = FocusWindow.make(width: 320, height: 120)
            _ = try KeyWindow.focusField(in: window, showing: Draft())
            return (window, try #require(window.contentView))
        }

        private func typed(_ text: String, in window: NSWindow) throws -> String {
            let editor = try #require(window.firstResponder as? NSTextView, "the field has the keyboard")
            editor.insertText(text, replacementRange: editor.selectedRange())
            return editor.string
        }

        @Test func closingByDismantleGivesTheFieldTheKeyboardBack() throws {
            let (window, host) = try typing()
            let viewer = PictureResponder()
            host.addSubview(viewer)
            #expect(window.firstResponder === viewer)
            // SwiftUI's route: `dismantleNSView`, then the view leaves the window.
            viewer.giveBack()
            viewer.removeFromSuperview()
            #expect(try typed(" there", in: window) == "Hello there")
        }

        @Test func closingByLeavingTheWindowGivesTheFieldTheKeyboardBack() throws {
            let (window, host) = try typing()
            let viewer = PictureResponder()
            host.addSubview(viewer)
            #expect(window.firstResponder === viewer)
            viewer.removeFromSuperview()
            #expect(try typed(" there", in: window) == "Hello there")
        }

        @Test func somethingTakingTheKeyboardMeanwhileKeepsIt() throws {
            let (window, host) = try typing()
            let viewer = PictureResponder()
            host.addSubview(viewer)
            let other = Responding()
            host.addSubview(other)
            window.makeFirstResponder(other)
            viewer.removeFromSuperview()
            #expect(window.firstResponder === other)
        }

        @Test func whatHadTheKeyboardGoneLeavesNothingDanglingAndTellsTheMessageBox() throws {
            let window = FocusWindow.make(width: 320, height: 120)
            let host = try #require(window.contentView)
            // Not a text field: `FocusWindow` forbids taking a focused one out of its window.
            let owner = Responding()
            host.addSubview(owner)
            try #require(window.makeFirstResponder(owner))
            let viewer = PictureResponder()
            host.addSubview(viewer)
            #expect(window.firstResponder === viewer)
            owner.removeFromSuperview()
            var told: NSWindow?
            let watch = NotificationCenter.default.addObserver(
                forName: PictureResponder.keyboardUnclaimed, object: window, queue: nil
            ) { told = $0.object as? NSWindow }
            defer { NotificationCenter.default.removeObserver(watch) }
            viewer.giveBack()
            viewer.removeFromSuperview()
            #expect(window.firstResponder === window)
            #expect(told === window)
        }

        @Test func theButtonsKeepNearMissesAboveBelowAndToTheRight() {
            let outset = PictureViewer.buttonRowOutset
            // Up to the top of the window's content and out to the bar's trailing edge.
            #expect(outset.top == PictureViewer.barInset.top)
            #expect(outset.trailing == PictureViewer.barInset.trailing)
            #expect(outset.bottom == 8)
            // The stretch between the name and the first button stays backdrop.
            #expect(outset.leading == 0)
            let inset = PictureViewer.buttonRowInset
            #expect(
                [inset.top, inset.leading, inset.bottom, inset.trailing]
                    == [-outset.top, -outset.leading, -outset.bottom, -outset.trailing])
        }

        private final class Responding: NSView {
            override var acceptsFirstResponder: Bool { true }
        }
    }
#endif
