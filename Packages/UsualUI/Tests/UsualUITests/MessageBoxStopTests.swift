#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac chat, while a reply runs: Stop is the box's corner button. With a draft the mic, Queue
    /// and Send sit left of it, apart, even in the narrowest chat; with files only Queue can take
    /// them, and Stop keeps the corner.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MessageBoxStopTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
            var quotes: [QuotedMessage] = []
            var running = true
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        /// The narrowest chat (`RootView.chatMinWidth`) less the box's 20 pt sides.
        private static let narrowest: CGFloat = 320

        private let draft = Draft()
        private let frames = Frames()
        private let window = FocusWindow.make(width: 760, height: 300, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        /// Reads the draft in its body, so the box hears `running` change.
        private struct Host: View {
            let draft: Draft
            let frames: Frames
            let width: CGFloat

            var body: some View {
                @Bindable var draft = draft
                MessageBox(
                    conversation: "atlas", text: $draft.text, placeholder: "Tell Atlas more", isRunning: draft.running,
                    canSend: true, stopLabel: "Stop Atlas",
                    attaching: AttachmentSending(
                        attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                        send: { _, _ in true }),
                    quotes: $draft.quotes, queue: { _ in }, send: { _ in }, stop: {}, stopsInCorner: true,
                    now: { Date(timeIntervalSinceReferenceDate: 0) }
                )
                .environment(\.testFrames) { name, frame in
                    if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
                }
                .transaction { $0.disablesAnimations = true }
                .frame(width: width)
            }
        }

        private func open(width: CGFloat = 600) {
            host.rootView = AnyView(
                Host(draft: draft, frames: frames, width: width).frame(height: 300, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: width, height: 300)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() },
                seen: { "\(frames.each.keys.sorted())" }, until: done)
        }

        @Test func anEmptyBoxHasTheMicThenStop() async throws {
            open()
            try await wait("Stop") { frames.each["boxStop"] != nil && frames.each["mic"] != nil }
            #expect(frames.each["send"] == nil && frames.each["queue"] == nil, "\(frames.each.keys.sorted())")
            let stop = try #require(frames.each["boxStop"])
            let box = try #require(frames.each["messageBox"])
            #expect(stop.width == 30 && stop.height == 30, "Stop \(stop)")
            #expect(box.maxX - stop.maxX <= 16, "Stop isn't in the corner: \(stop) in \(box)")
        }

        @Test func aDraftPutsMicQueueSendAndStopApartInTheNarrowestChat() async throws {
            draft.text = "Also cover the nightly re-index"
            open(width: Self.narrowest)
            try await wait("four buttons") {
                ["mic", "queue", "send", "boxStop"].allSatisfy { frames.each[$0] != nil }
            }
            let row = ["mic", "queue", "send", "boxStop"].compactMap { frames.each[$0] }
            let box = try #require(frames.each["messageBox"])
            print(
                "MessageBoxStop: box \(box) "
                    + zip(["mic", "queue", "send", "stop"], row).map { "\($0) \($1)" }.joined(separator: ", "))
            for (left, right) in zip(row, row.dropFirst()) {
                #expect(left.maxX <= right.minX, "\(left) runs into \(right)")
                #expect(abs(left.midY - right.midY) < 0.5)
            }
            #expect(row.allSatisfy { box.contains($0) }, "a button leaves the box: \(row) \(box)")
            if let attach = frames.each["attach"] { #expect(attach.maxX <= row[0].minX) }
        }

        @Test func filesQueueBesideStop() async throws {
            draft.attachments = [HermesKit.Attachment(name: "notes.txt", data: Data("hello".utf8))]
            open()
            try await wait("Queue and Stop") { frames.each["queue"] != nil && frames.each["boxStop"] != nil }
            #expect(frames.each["send"] == nil, "a running reply can't take files: \(frames.each.keys.sorted())")
            let queue = try #require(frames.each["queue"])
            let stop = try #require(frames.each["boxStop"])
            #expect(queue.maxX <= stop.minX)
        }

        @Test func theReplyEndingGivesTheCornerBackWithoutResizingTheBox() async throws {
            open()
            try await wait("Stop") { frames.each["boxStop"] != nil }
            let during = try #require(frames.each["messageBox"])
            draft.running = false
            try await wait("the mic alone") { frames.each["boxStop"] == nil && frames.each["mic"] != nil }
            #expect(
                frames.each["messageBox"] == during, "box \(during) -> \(String(describing: frames.each["messageBox"]))"
            )
            draft.text = "hi"
            draft.running = true
            try await wait("Stop with a draft") { frames.each["boxStop"] != nil && frames.each["send"] != nil }
            #expect(frames.each["messageBox"]?.height == during.height)
            draft.running = false
            try await wait("Send in the corner") { frames.each["boxStop"] == nil && frames.each["send"] != nil }
            #expect(frames.each["messageBox"]?.height == during.height)
        }
    }
#endif
