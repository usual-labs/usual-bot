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

        private func listening(width: CGFloat = 600, after draft: String = "") async throws {
            try await open(width: width, after: draft)
            await settle { ears.began }
            try #require(ears.began, "the box didn't start listening")
        }

        private func open(width: CGFloat, after draft: String = "") async throws {
            self.draft.text = draft
            host.rootView = AnyView(box(width: width).frame(height: 300, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: width, height: 300)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
        }

        /// A click in the middle of what reported `name`.
        private func click(_ name: String) throws {
            let frame = try #require(frames.each[name], "no \(name) in \(frames.each.keys.sorted())")
            let y = host.isFlipped ? frame.midY : host.bounds.height - frame.midY
            let point = host.convert(CGPoint(x: frame.midX, y: y), to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(
                    with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                window.sendEvent(event)
            }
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

        /// The box at rest: the text's row, then `+` and the corner button (#360).
        private static let restHeight: CGFloat = 84

        /// The corner button's trailing edge in a box `width` wide, as at rest.
        private static func corner(_ width: CGFloat) -> CGFloat { width - 16 }

        /// The field on its own row, above the buttons'.
        private func expectFieldAbove(_ row: [CGRect], sourceLocation: SourceLocation = #_sourceLocation) throws {
            let field = try require(["field"])[0]
            #expect(field.maxY <= row.map(\.minY).min()!, "\(field) \(row)", sourceLocation: sourceLocation)
        }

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

        /// A take keeps the box as at rest, two rows: the words above, then ✕, the time, the bars,
        /// Stop and Send, Send still in its corner.
        @Test func aTakeKeepsTheBoxAtRest() async throws {
            try await listening()
            ears.live("check the backups")
            await settle { draft.text == "check the backups" }
            #expect(boxHeight == Self.restHeight)
            let row = try require(["cancel", "timer", "bars", "mic", "send"])
            expectInOrder(row)
            try expectFieldAbove(row)
            #expect(row[4].maxX == Self.corner(600), "\(row[4])")
            // ✕ in `+`'s frame, `+` under it unseen.
            #expect(try require(["attach"])[0] == row[0])
            #expect(frames.each["fill"] == nil)
            #expect(frames.each["call"] == nil)
            // Timer · bars 4 pt apart (8 to the eye: the bars start 2 pt in), the bars 8 pt from Stop,
            // Stop 6 pt from Send.
            #expect(abs(row[2].minX - row[1].maxX - 4) < 0.5, "\(row)")
            #expect(abs(row[3].minX - row[2].maxX - 8) < 0.5, "\(row)")
            #expect(abs(row[4].minX - row[3].maxX - 6) < 0.5, "\(row)")
            #expect(row[2].width == 60 && row[2].height == 18, "\(row[2])")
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
            #expect(boxHeight > Self.restHeight)
        }

        /// In a narrow box the buttons' row still holds ✕, Stop and Send in order, Send in its
        /// corner, and the row never asks for more than it's given. The words have their own row
        /// since #360, so the bars and the time no longer give way to them.
        @Test(arguments: [360.0, 300.0, 250.0])
        func aNarrowBoxKeepsTheButtonsInOrder(width: CGFloat) async throws {
            try await listening(width: width)
            ears.live("check")
            await settle { draft.text == "check" }
            let row = try require(["cancel", "mic", "send"])
            expectInOrder(row)
            try expectFieldAbove(row)
            #expect(row[2].maxX == Self.corner(width), "\(row[2])")
            #expect(frames.each["box"]?.width == width)
            #expect(boxHeight == Self.restHeight)
        }

        /// A box too narrow for the bars draws the time, or nothing, and not the bars over it.
        @Test func aNarrowBoxDrawsNoBarsWhenTheyDoNotFit() async throws {
            try await listening(width: 200)
            ears.live("check")
            await settle { draft.text == "check" }
            #expect(frames.each["bars"] == nil, "\(frames.each)")
            let status = try require(["status"])[0]
            if let timer = frames.each["timer"] {
                #expect(timer.minX >= status.minX - 0.5 && timer.maxX <= status.maxX + 0.5, "\(timer) \(status)")
            }
            let send = try require(["send"])[0]
            #expect(status.maxX <= send.minX + 0.5, "\(status) \(send)")
            #expect(send.maxX == Self.corner(200), "\(send)")
        }

        /// "Preparing…" and "Sending…" at the narrowest: ✕, Stop and Send in order, with nothing over
        /// another, the words on their own row.
        @Test(arguments: ["starting", "sending"])
        func aNarrowBoxKeepsTheFieldWhileStartingAndSending(state: String) async throws {
            if state == "starting" {
                ears.holdsPermission = true
                try await open(width: 250)
                await settle { frames.each["label"] != nil || frames.each["status"] != nil }
            } else {
                try await listening(width: 250)
                ears.live("check")
                await settle { draft.text == "check" }
                try click("send")
                await settle { ears.transcripts == 1 }
                try #require(ears.transcripts == 1, "Send didn't stop the recording")
            }
            await settle()
            let row = try require(["cancel", "mic", "send"])
            expectInOrder(row)
            try expectFieldAbove(row)
            #expect(row[2].maxX == Self.corner(250), "\(row[2])")
            if let label = frames.each["label"] { expectInOrder([row[0], label, row[1]]) }
            #expect(boxHeight == Self.restHeight)
            ears.answerPermission()
            ears.hears("")
        }

        /// ✕ after words that wrapped gives back the box as it was: the draft's row and the buttons'.
        @Test func cancelAfterWrappedWordsGivesTheOneRowBack() async throws {
            try await listening(after: "hello there")
            ears.live(
                Array(repeating: "check the backups before the release goes out", count: 3).joined(separator: " "))
            await settle { draft.text.count > 40 }
            await settle()
            #expect(boxHeight > Self.restHeight)
            try click("cancel")
            await settle { draft.text == "hello there" }
            await settle()
            #expect(draft.text == "hello there")
            #expect(boxHeight == Self.restHeight, "\(frames.each)")
            let row = try require(["attach", "send"])
            expectInOrder(row)
            try expectFieldAbove(row)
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
