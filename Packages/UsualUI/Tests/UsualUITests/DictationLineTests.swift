#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac's take keeps the box on one row: ✕ in `+`'s place, the words in the field, then the
    /// time, the bars, Stop and Send. The real box, hosted, its controls reporting where they are.
    @MainActor @Suite(.serialized) struct DictationLineTests {
        @Observable final class Draft {
            var text = ""
            var attachments: [HermesKit.Attachment] = []
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let draft = Draft()
        private let ears = TestEars()
        private let frames = Frames()
        private let window = FocusWindow.make(width: 760, height: 300, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func box(width: CGFloat) -> some View {
            @Bindable var draft = draft
            let ears = ears
            let frames = frames
            return MessageBox(
                conversation: "forge", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop",
                attaching: AttachmentSending(
                    attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                    send: { _, _ in true }),
                startCall: {}, send: { _ in }, stop: {}, now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }, bar: false))
            .environment(\.testFrames) { frames.each[$0] = $1 }
            .transaction { $0.disablesAnimations = true }
            .frame(width: width)
            .onGeometryChange(for: CGSize.self, of: \.size) { frames.each["box"] = CGRect(origin: .zero, size: $0) }
        }

        private func listening(width: CGFloat = 600) async throws {
            host.rootView = AnyView(box(width: width).frame(height: 300, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: width, height: 300)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
            await settle { ears.began }
            try #require(ears.began, "the box didn't start listening")
        }

        private func settle(until done: () -> Bool = { false }) async {
            for _ in 0..<400 where !done() {
                await Task.yield()
                host.layoutSubtreeIfNeeded()
            }
            for _ in 0..<20 {
                await Task.yield()
                host.layoutSubtreeIfNeeded()
            }
        }

        /// The box's own height, as the chat lays it out.
        private var boxHeight: CGFloat { frames.each["box"]?.height ?? 0 }

        private func require(_ names: [String]) throws -> [CGRect] {
            try names.map { try #require(frames.each[$0], "no \($0) in \(frames.each.keys.sorted())") }
        }

        /// One row, left to right, on one centre line.
        private func expectInOrder(_ row: [CGRect], sourceLocation: SourceLocation = #_sourceLocation) {
            #expect(
                zip(row, row.dropFirst()).allSatisfy { $0.maxX <= $1.minX }, "\(row)", sourceLocation: sourceLocation)
            let middles = row.map(\.midY)
            #expect(middles.max()! - middles.min()! < 1, "\(row)", sourceLocation: sourceLocation)
        }

        @Test func aTakeStaysOnOneRowAt44() async throws {
            try await listening()
            ears.live("check the backups")
            await settle { draft.text == "check the backups" }
            #expect(boxHeight == 44)
            let row = try require(["cancel", "field", "timer", "bars", "mic", "send"])
            expectInOrder(row)
            // ✕ in `+`'s frame, `+` under it unseen.
            #expect(try require(["attach"])[0] == row[0])
            #expect(frames.each["fill"] == nil)
            #expect(frames.each["call"] == nil)
            // Timer · bars 8 pt apart, the bars 8 pt from Stop, Stop 6 pt from Send.
            #expect(abs(row[3].minX - row[2].maxX - 8) < 0.5, "\(row)")
            #expect(abs(row[4].minX - row[3].maxX - 8) < 0.5, "\(row)")
            #expect(abs(row[5].minX - row[4].maxX - 6) < 0.5, "\(row)")
            #expect(row[3].width == 60 && row[3].height == 18, "\(row[3])")
        }

        /// Words past one line grow the box as typing does: the words above, the row below, the bars
        /// still beside Stop.
        @Test func wrappedWordsExpandWithTheBarsBesideStop() async throws {
            try await listening()
            ears.live(
                Array(repeating: "check the backups before the release goes out", count: 3).joined(separator: " "))
            await settle { !draft.text.isEmpty }
            await settle()
            let row = try require(["cancel", "timer", "bars", "mic", "send"])
            expectInOrder(row)
            let field = try require(["field"])[0]
            #expect(field.maxY <= row[0].minY, "\(field) \(row)")
            #expect(frames.each["fill"] == nil)
            #expect(boxHeight > 44 + 20)
        }

        /// Short of room the bars go first, then the time; the field keeps its 120 pt, and the row
        /// never asks for more than it's given.
        @Test(arguments: [(360.0, true, true), (300.0, true, false), (250.0, false, false)])
        func aNarrowBoxDropsTheBarsThenTheTime(width: CGFloat, timer: Bool, bars: Bool) async throws {
            try await listening(width: width)
            ears.live("check")
            await settle { draft.text == "check" }
            #expect((frames.each["timer"] != nil) == timer, "\(frames.each)")
            #expect((frames.each["bars"] != nil) == bars, "\(frames.each.keys.sorted())")
            let row = try require(["cancel", "field", "mic", "send"])
            expectInOrder(row)
            #expect(row[1].width >= 120, "\(row[1])")
            #expect(row[3].maxX <= width - 8, "\(row[3])")
            #expect(frames.each["box"]?.width == width)
            #expect(boxHeight == 44)
        }

        /// The time from when listening began, not starting; held once it stopped.
        @Test func theTimerCountsFromListening() async throws {
            let dictation = Dictation()
            var clock = Date(timeIntervalSinceReferenceDate: 100)
            dictation.now = { clock }
            let box = TestBox()
            dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
            #expect(dictation.listened(at: clock) == nil)
            clock += 5
            await settle { ears.began }
            let since = clock
            for (seconds, shown) in [(0.0, "0:00"), (59.9, "0:59"), (60, "1:00"), (600, "10:00")] {
                #expect(VoiceNoteRecorder.clock(dictation.listened(at: since + seconds) ?? -1) == shown)
            }
            clock += 7
            dictation.stop()
            #expect(dictation.listened(at: since + 300) == 7)
        }
    }
#endif
