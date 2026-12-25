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
    /// One window, two layouts (closed, then open), each a reply and a routine. No real wait:
    /// geometry is read after the hosting view has laid out. The opened output is the text area
    /// under the routine's line.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct RoutineOutputToggleTests {
        final class Frames {
            var stack = CGRect.zero
            var reply = CGRect.zero
            var replyText = CGRect.zero
            var routine = CGRect.zero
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

        private static let output = """
            # Lesson notes

            - The kickoff went unread, so Tuesday repeated Monday's introduction without starting a new block.
            - You answered the first card on Wednesday with no hint, then asked to stop at ten minutes.
            - The phrases stay saved. A short lesson still counts, and the kickoff can move to a time that fits.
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
        /// folded routine whose output is a title and a bulleted list.
        private struct Chat: View {
            let frames: Frames
            var body: some View {
                VStack(alignment: .leading, spacing: 12) {
                    replyRow
                    routineRow
                }
                .modifier(Probe(frames: frames, into: \.stack))
                .environment(\.tablesMatchBubbles, false)
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity)
            }

            private var replyRow: some View {
                MessageRow(
                    item: TranscriptItem(id: 7_410_001, content: .assistant(Self.reply)), text: Self.reply,
                    author: "Tutor", agentName: "Tutor", isMine: false
                ) {
                    AgentBubble {
                        MarkdownView(Self.reply).modifier(Probe(frames: frames, into: \.replyText))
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

        /// The opened output, the text area under the routine's line, in the chat's coordinates.
        private func outputFrame(in host: NSView, window: NSWindow) -> CGRect? {
            let areas = elements(in: host).filter { $0.accessibilityRole?() == .textArea }
            // The reply is the upper text area; the opened output is the one under the routine.
            let heading = areas.min { $0.accessibilityFrame().minY < $1.accessibilityFrame().minY }
            guard let heading else { return nil }
            let frame = heading.accessibilityFrame()
            let inWindow = window.convertFromScreen(frame)
            guard let content = window.contentView else { return nil }
            let local = content.convert(inWindow, from: nil)
            // AppKit's origin is bottom-leading; the chat's is top-leading.
            return CGRect(
                x: local.minX, y: content.bounds.height - local.maxY, width: local.width, height: local.height)
        }

        private func pressRoutine(in host: NSView) throws {
            let name = TranscriptItem.Content.routineLabel("Lesson notes")
            let button = try #require(
                labelled(name, in: host) ?? labelled("\(name), Collapsed", in: host),
                "no folded routine line to open")
            #expect(button.accessibilityPerformPress?() == true)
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

        @Test func openedRoutineOutputTakesAReplyBubblesEdgeAndWidth() throws {
            try withFoldedRoutines {
                let frames = Frames()
                let width = Self.phone + 2 * ThreadPane.contentMargin
                let (host, window) = layOut(Chat(frames: frames), width: width)
                try pressRoutine(in: host)
                let output = try #require(outputFrame(in: host, window: window), "opened output has no text")
                let text = frames.replyText
                let bubble = frames.reply
                #expect(text.width > 0 && bubble.width > 0, "reply \(bubble) text \(text)")
                // The output's words sit where a reply's words sit, and take the same width.
                #expect(output.minX == text.minX, "output \(output) reply text \(text) bubble \(bubble)")
                #expect(output.width == text.width, "output \(output) reply text \(text) bubble \(bubble)")
                #expect(output.maxX <= bubble.maxX + 0.5, "output \(output) bubble \(bubble)")
            }
        }
    }
#endif
