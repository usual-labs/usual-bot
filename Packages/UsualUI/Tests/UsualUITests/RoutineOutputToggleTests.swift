#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Opening a folded routine must leave every other row's wrap and place as they were, and the
    /// opened output must sit where a reply from the same Bot sits. Laid out at an iPhone width,
    /// with iPhone's table and bubble rules, as `ReplyWidthTests` lays those out on the Mac.
    ///
    /// Two windows: the chat closed and open, and a reply of the output's own words. No real
    /// wait: geometry is read after the hosting view has laid out.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct RoutineOutputToggleTests {
        final class Frames {
            var stack = CGRect.zero
            var reply = CGRect.zero
            var replyText = CGRect.zero
            var routine = CGRect.zero
            var output = CGRect.zero
        }

        /// A phone's row: 370 pt inside a 402 pt screen with 16 pt margins (`ReplyWidthTests`).
        private static let phone: CGFloat = 370

        private static let reply = """
            Here's where this week's lessons stand, and what I'd change before Sunday.

            Monday's kickoff went unread, so Tuesday picked up the same introduction. You answered the
            first card without a hint, then stopped. Wednesday you asked for ten minutes and we used
            them on the two phrases that still needed work.

            Nothing is lost. The phrases stay saved, and a short lesson still counts as a full one if
            the evening is busy. Tell me a time that fits and I'll move the kickoff to it.
            """

        /// A title and three bullets, each a paragraph of the reply, so the opened bubble wraps
        /// where the reply wraps. Few enough lines that the peek shows all of it.
        private static let output = """
            # Lesson notes

            - Here's where this week's lessons stand, and what I'd change before Sunday. Monday's kickoff went unread, so Tuesday picked up the same introduction.
            - You answered the first card without a hint, then stopped. Wednesday you asked for ten minutes and we used them on the two phrases that still needed work.
            - Nothing is lost. The phrases stay saved, and a short lesson still counts as a full one if the evening is busy. Tell me a time that fits and I'll move the kickoff to it.
            """

        private struct Probe: ViewModifier {
            let frames: Frames
            let into: ReferenceWritableKeyPath<Frames, CGRect>

            func body(content: Content) -> some View {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("chat"))
                } action: {
                    frames[keyPath: into] = $0
                }
            }
        }

        /// The conversation's rows as iPhone stacks them: a reply of a few paragraphs, then a
        /// folded routine whose output is a title and a bulleted list. `replyText` swaps the
        /// reply's words, so a bubble of the output's own words can be measured beside it.
        private struct Chat: View {
            let frames: Frames
            var replyText: String = RoutineOutputToggleTests.reply
            var showsRoutine = true
            var body: some View {
                VStack(alignment: .leading, spacing: 12) {
                    replyRow
                    if showsRoutine { routineRow }
                }
                .modifier(Probe(frames: frames, into: \.stack))
                .environment(\.tablesMatchBubbles, false)
                .environment(\.routineOutputFrame) { frames.output = $0 }
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity)
            }

            private var replyRow: some View {
                MessageRow(
                    item: TranscriptItem(id: 7_410_001, content: .assistant(replyText)), text: replyText,
                    author: "Tutor", agentName: "Tutor", isMine: false
                ) {
                    AgentBubble {
                        MarkdownView(replyText).modifier(Probe(frames: frames, into: \.replyText))
                    }
                    .modifier(Probe(frames: frames, into: \.reply))
                }
            }

            private var routineRow: some View {
                RoutineLine(
                    item: TranscriptItem(
                        id: 7_410_002, content: .routine(name: "Lesson notes", output: Self.output)),
                    name: "Lesson notes", output: Self.output, agentName: "Tutor"
                )
                .modifier(Probe(frames: frames, into: \.routine))
            }

            private static let reply = RoutineOutputToggleTests.reply
            private static let output = RoutineOutputToggleTests.output
        }

        private func layOut(_ view: some View, width: CGFloat) -> (NSView, NSWindow) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 1200), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: view.frame(width: width, height: 1200, alignment: .topLeading)
                    .coordinateSpace(.named("chat"))
                    .environment(\.accessibilityEnabled, true))
            window.contentView = host
            window.orderFrontRegardless()
            for _ in 0..<8 {
                host.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return (host, window)
        }

        private func withFoldedRoutines(_ work: () throws -> Void) rethrows {
            let key = AppPreferences.showRoutineResultsKey
            let previous = UserDefaults.standard.object(forKey: key)
            UserDefaults.standard.set(false, forKey: key)
            defer {
                if let previous {
                    UserDefaults.standard.set(previous, forKey: key)
                } else {
                    UserDefaults.standard.removeObject(forKey: key)
                }
            }
            try work()
        }

        private func labelled(_ label: String, in view: NSView) -> AnyObject? {
            elements(in: view).first { ($0.accessibilityLabel?() ?? "") == label }
        }

        private func elements(in view: NSView) -> [AnyObject] {
            var found: [AnyObject] = []
            func walk(_ element: Any) {
                let object = element as AnyObject
                if object.isAccessibilityElement?() == true { found.append(object) }
                for child in object.accessibilityChildren?() ?? [] { walk(child) }
            }
            walk(view)
            return found
        }

        /// `settles: false` presses and lays out once, with no run-loop turn. A turn in a whole
        /// package run also runs other suites' main-actor work, and can take seconds.
        private func pressRoutine(in host: NSView, settles: Bool = true) throws {
            let name = TranscriptItem.Content.routineLabel("Lesson notes")
            let button = try #require(
                labelled(name, in: host) ?? labelled("\(name), Collapsed", in: host)
                    ?? labelled("\(name), Expanded", in: host),
                "no folded routine line to open")
            #expect(button.accessibilityPerformPress?() == true)
            guard settles else {
                host.layoutSubtreeIfNeeded()
                return
            }
            for _ in 0..<8 {
                host.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        @Test func openingARoutineLeavesTheReplyAboveItWhereItWas() throws {
            try withFoldedRoutines {
                let frames = Frames()
                let width = Self.phone + 2 * ThreadPane.contentMargin
                let (host, _) = layOut(Chat(frames: frames), width: width)
                #expect(frames.reply.width > 0 && frames.replyText.width > 0, "\(frames.reply) \(frames.replyText)")
                let reply = frames.reply
                let text = frames.replyText
                let stack = frames.stack
                try pressRoutine(in: host)
                #expect(frames.stack.width == stack.width, "stack \(stack) then \(frames.stack)")
                #expect(frames.reply == reply, "reply \(reply) then \(frames.reply)")
                #expect(frames.replyText.width == text.width, "text \(text) then \(frames.replyText)")
                #expect(frames.reply.minY == reply.minY, "reply minY \(reply.minY) then \(frames.reply.minY)")
            }
        }

        @Test func aClosedRoutineDoesNotBuildItsOutput() throws {
            try withFoldedRoutines {
                let frames = Frames()
                let width = Self.phone + 2 * ThreadPane.contentMargin
                let (host, _) = layOut(Chat(frames: frames), width: width)
                #expect(frames.output == .zero, "closed routine recorded \(frames.output)")
                try pressRoutine(in: host)
                #expect(frames.output.width > 0, "opened routine recorded \(frames.output)")
                // Read before the run loop turns: the close animation is 0.2 s. Under Reduce Motion
                // there's none and the output goes at once. GitHub's macOS runners have it on
                // (runner-images `configure-system.sh`), so CI checks that way.
                try pressRoutine(in: host, settles: false)
                if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                    #expect(frames.output == .zero, "under Reduce Motion the close kept \(frames.output)")
                } else {
                    #expect(frames.output.width > 0, "close dropped the output before the animation ended")
                }
                // Leaving the tree when the animation ends records a zero frame.
                let end = Date().addingTimeInterval(5)
                while frames.output != .zero, Date() < end {
                    host.layoutSubtreeIfNeeded()
                    RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                }
                #expect(frames.output == .zero, "closed routine recorded \(frames.output)")
            }
        }

        @Test func openedRoutineOutputTakesAReplyBubblesEdgeAndWidth() throws {
            try withFoldedRoutines {
                let frames = Frames()
                let width = Self.phone + 2 * ThreadPane.contentMargin
                let (host, _) = layOut(Chat(frames: frames), width: width)
                try pressRoutine(in: host)
                let output = frames.output
                // A reply of the same words: the bubble the output should match.
                let same = Frames()
                _ = layOut(Chat(frames: same, replyText: Self.output, showsRoutine: false), width: width)
                let bubble = same.reply
                #expect(output.width > 0 && bubble.width > 0, "output \(output) bubble \(bubble)")
                #expect(output.minX == bubble.minX, "output \(output) bubble \(bubble)")
                #expect(output.width == bubble.width, "output \(output) bubble \(bubble)")
            }
        }
    }
#endif
