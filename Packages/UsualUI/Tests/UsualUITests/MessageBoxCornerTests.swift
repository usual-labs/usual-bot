#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac: at rest the message box's corner is the mic while empty, and Send with the mic
    /// beside it once there's something to send. The call button is not in the box.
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

        private func box(isRunning: Bool = false, width: CGFloat = 600) -> some View {
            @Bindable var draft = draft
            let frames = frames
            return MessageBox(
                conversation: "atlas", text: $draft.text, placeholder: "Message", isRunning: isRunning, canSend: true,
                stopLabel: "Stop",
                attaching: AttachmentSending(
                    attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                    send: { _, _ in true }),
                quotes: $draft.quotes, startCall: {}, queue: isRunning ? { _ in } : nil, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.testFrames) { name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
            .transaction { $0.disablesAnimations = true }
            .frame(width: width)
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

        @Test func typingHiShowsSendAndKeepsTheMic() async throws {
            open()
            try await wait("the empty box's mic") { frames.each["mic"] != nil }
            draft.text = "hi"
            try await wait("Send after typing") { frames.each["send"] != nil }
            let send = try #require(frames.each["send"], "\(frames.each.keys.sorted())")
            let mic = try #require(frames.each["mic"], "with a draft the mic stays: \(frames.each.keys.sorted())")
            #expect(!mic.intersects(send), "mic \(mic) send \(send)")
            #expect(abs((send.minX - mic.maxX) - 6) < 1, "mic \(mic) send \(send) spacing \(send.minX - mic.maxX)")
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

        @Test func aQuotedReplyWithNoTextShowsSendAndTheMic() async throws {
            draft.quotes = [QuotedMessage(author: "Atlas", selection: "fast", note: "Why?")]
            open()
            try await wait("Send for a quoted reply") { frames.each["send"] != nil }
            #expect(frames.each["send"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["mic"] != nil, "\(frames.each.keys.sorted())")
        }

        @Test func aFileWithNoTextShowsSendAndTheMic() async throws {
            draft.attachments = [HermesKit.Attachment(name: "notes.txt", data: Data("hello".utf8))]
            open()
            try await wait("Send for a file") { frames.each["send"] != nil }
            #expect(frames.each["send"] != nil, "\(frames.each.keys.sorted())")
            #expect(frames.each["mic"] != nil, "\(frames.each.keys.sorted())")
        }

        /// Chat at its 360 pt floor, less the pane's 20 pt margins: 320 pt for the box.
        @Test func aDraftKeepsTheMicAndSendInsideTheNarrowestChat() async throws {
            draft.text = "hi"
            let narrow = FocusWindow.make(width: 320, height: 300, style: [.borderless])
            let narrowHost = NSHostingView(rootView: AnyView(box(width: 320).frame(height: 300, alignment: .bottom)))
            narrowHost.frame = NSRect(x: 0, y: 0, width: 320, height: 300)
            narrow.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            narrow.contentView = narrowHost
            narrow.orderFrontRegardless()
            try await poll("Send in the narrow box") {
                narrowHost.layoutSubtreeIfNeeded()
            } until: {
                frames.each["send"] != nil
            }
            let mic = try #require(frames.each["mic"])
            let send = try #require(frames.each["send"])
            let attach = try #require(frames.each["attach"])
            #expect(mic.minX >= 0 && send.maxX <= 320, "mic \(mic) send \(send)")
            #expect(attach.minX >= 0, "attach \(attach)")
            #expect(!mic.intersects(send), "mic \(mic) send \(send)")
            #expect(abs((send.minX - mic.maxX) - 6) < 1, "spacing \(send.minX - mic.maxX)")
        }

        @Test func aDraftWhileAReplyRunsKeepsTheMicBesideSend() async throws {
            draft.text = "hi"
            host.rootView = AnyView(box(isRunning: true).frame(height: 300, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: 600, height: 300)
            window.contentView = host
            window.orderFrontRegardless()
            try await wait("Send while a reply runs") { frames.each["send"] != nil }
            let mic = try #require(frames.each["mic"])
            let send = try #require(frames.each["send"])
            #expect(!mic.intersects(send), "mic \(mic) send \(send)")
            #expect(mic.maxX < send.minX, "mic \(mic) send \(send)")
        }
    }
#endif
