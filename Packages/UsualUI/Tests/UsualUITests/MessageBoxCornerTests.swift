#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: at rest the message box's corner is the mic while empty, and Send once there's
    /// something to send. The call button is not in the box.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MessageBoxCornerTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
            var quotes: [QuotedMessage] = []
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let draft = Draft()
        private let frames = Frames()
        private let window = FocusWindow.make(width: 760, height: 300, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func box() -> some View {
            @Bindable var draft = draft
            let frames = frames
            return MessageBox(
                conversation: "atlas", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop",
                attaching: AttachmentSending(
                    attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                    send: { _, _ in true }),
                quotes: $draft.quotes, startCall: {}, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
            .transaction { $0.disablesAnimations = true }
            .frame(width: 600)
        }

        private func open() {
            host.rootView = AnyView(box().frame(height: 300, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: 600, height: 300)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        @Test func anEmptyBoxShowsTheMicNotSendOrCall() async throws {
            open()
            try await wait("the empty box's mic") { frames.each["mic"] != nil && frames.each["attach"] != nil }
            #expect(frames.each["mic"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["send"] == nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["call"] == nil, "\(frames.each.keys.sorted())")
        }

        @Test func typingHiShowsSendAndHidesTheMic() async throws {
            open()
            try await wait("the empty box's mic") { frames.each["mic"] != nil }
            draft.text = "hi"
            try await wait("Send after typing") { frames.each["send"] != nil }
            #expect(frames.each["send"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["mic"] == nil, "\(frames.each.keys.sorted())")
        }

        @Test func emptyingTheBoxBringsTheMicBack() async throws {
            draft.text = "hi"
            open()
            try await wait("Send with text") { frames.each["send"] != nil }
            draft.text = ""
            try await wait("the mic once empty") { frames.each["mic"] != nil && frames.each["send"] == nil }
            #expect(frames.each["mic"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["send"] == nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["call"] == nil, "\(frames.each.keys.sorted())")
        }

        @Test func aQuotedReplyWithNoTextShowsSendNotTheMic() async throws {
            draft.quotes = [QuotedMessage(author: "Atlas", selection: "fast", note: "Why?")]
            open()
            try await wait("Send for a quoted reply") { frames.each["send"] != nil }
            #expect(frames.each["send"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["mic"] == nil, "\(frames.each.keys.sorted())")
        }

        @Test func aFileWithNoTextShowsSendNotTheMic() async throws {
            draft.attachments = [HermesKit.Attachment(name: "notes.txt", data: Data("hello".utf8))]
            open()
            try await wait("Send for a file") { frames.each["send"] != nil }
            #expect(frames.each["send"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["mic"] == nil, "\(frames.each.keys.sorted())")
        }
    }
#endif
