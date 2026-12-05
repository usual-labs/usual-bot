#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    extension EnvironmentValues {
        /// A value that only a message reads.
        @Entry fileprivate var tone = 0
    }

    /// The messages have a hosting view of their own, which takes over the conversation's
    /// environment (`handsOnEnvironment`).
    @MainActor struct TranscriptScrollerTests {
        /// What's set around a conversation.
        @MainActor @Observable final class Outside {
            var tone = 0
            var assistive = false
        }

        /// What the message last read.
        @MainActor final class Seen {
            var tone = -1
        }

        struct Message: View {
            let seen: Seen
            @Environment(\.tone) private var tone

            var body: some View {
                let _ = seen.tone = tone
                Text(verbatim: "Tone \(tone)")
            }
        }

        struct Chat: View {
            let outside: Outside
            let seen: Seen

            var body: some View {
                ConversationScroll { Message(seen: seen) }
                    .environment(\.tone, outside.tone)
                    .environment(\.accessibilityEnabled, outside.assistive)
            }
        }

        private let outside = Outside()
        private let seen = Seen()
        private let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
            defer: false)

        init() {
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: Chat(outside: outside, seen: seen))
            settle()
        }

        /// The conversation's update reaches the messages' hosting view a pass later.
        private func settle() {
            for _ in 0..<4 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        private func messages(in view: NSView?) -> NSView? {
            guard let view else { return nil }
            if let scroll = view as? TranscriptScrollView { return scroll.documentView?.subviews.first }
            return view.subviews.lazy.compactMap { messages(in: $0) }.first
        }

        /// Nothing outside the messages reads `tone`, so SwiftUI has no other reason to say it changed.
        @Test func aMessageHearsOfAChangeThatOnlyItReads() {
            #expect(seen.tone == 0)
            outside.tone = 7
            settle()
            #expect(seen.tone == 7)
            outside.tone = 8
            settle()
            #expect(seen.tone == 8)
        }

        /// SwiftUI makes accessibility elements only where the environment says an assistive
        /// technology is on. A chat built before VoiceOver was turned on had none. Nothing asks
        /// for them before it's on, as nothing does in the app: asking is what would make SwiftUI
        /// count that value as read.
        @Test func theMessagesAreThereForVoiceOverTurnedOnLater() throws {
            let messages = try #require(messages(in: window.contentView))
            outside.assistive = true
            settle()
            #expect(messages.accessibilityChildren()?.isEmpty == false)
        }
    }
#endif
