#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The real message box with the iPhone's bar (`DictationFake.bar`), hosted on the Mac: its
    /// row in a take, and again after Try Again, where its controls report they are (`testFrames`).
    @MainActor @Suite(.serialized) struct DictationBarBoxTests {
        @Observable final class Draft {
            var text = ""
        }

        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        @MainActor final class Ears {
            var current = TestEars()
        }

        private let draft = Draft()
        private let earsBox = Ears()
        private var ears: TestEars { earsBox.current }
        private let frames = Frames()
        private let window = FocusWindow.make(width: 378, height: 220, style: [.borderless])
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func listening(after text: String = "") async throws {
            earsBox.current = TestEars()
            draft.text = text
            @Bindable var draft = draft
            let ears = ears
            let frames = frames
            let box = MessageBox(
                conversation: "forge", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop", startCall: {}, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }, bar: true))
            .environment(\.testFrames) { frames.each[$0] = $1 }
            .onGeometryChange(for: CGRect.self) {
                $0.frame(in: .global)
            } action: {
                frames.each["box"] = $0
            }
            host.rootView = AnyView(box.frame(width: 378, height: 220, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: 378, height: 220)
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

        /// A click in the middle of what reported `name`.
        private func click(_ name: String) throws {
            let frame = try #require(frames.each[name], "no \(name) in \(frames.each.keys.sorted())")
            // SwiftUI's frames run down from the top.
            let y = host.isFlipped ? frame.midY : host.bounds.height - frame.midY
            let point = host.convert(CGPoint(x: frame.midX, y: y), to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(
                    with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                window.sendEvent(event)
            }
        }

        /// What's in the box now, once it has settled and its motion has ended: a slot reports
        /// where it is on the way (`DictationBar.Slot`).
        private func shown() async -> [String: CGRect] {
            await settle()
            // sleep-ok: the box's 0.25 s motion runs on the clock, and no event marks its end.
            try? await Task.sleep(for: .milliseconds(400))
            await settle()
            return frames.each
        }

        /// ✕, your voice, Stop and Send, left to right on one line at the box's bottom, the field's
        /// line above them, and nothing of the idle row.
        private func expectTheRow(sourceLocation: SourceLocation = #_sourceLocation) async throws {
            let shown = await shown()
            let row = try ["cancel", "fill", "mic", "send"].map {
                try #require(shown[$0], "no \($0) in \(shown.keys.sorted())", sourceLocation: sourceLocation)
            }
            #expect(
                zip(row, row.dropFirst()).allSatisfy { $0.maxX <= $1.minX }, "\(row)", sourceLocation: sourceLocation)
            // On one centre line, to the half point a 1x screen rounds a slot to.
            let middles = row.map(\.midY)
            #expect(middles.max()! - middles.min()! < 1, "\(row)", sourceLocation: sourceLocation)
            #expect(shown["call"] == nil, sourceLocation: sourceLocation)
            let field = try #require(shown["field"], sourceLocation: sourceLocation)
            #expect(field.maxY <= row[0].minY, "\(field) \(row)", sourceLocation: sourceLocation)
        }

        /// Opens the box already taking, as `USUALBOT_SHOW_DICTATION` does, at this text size.
        private func openTaking(size: DynamicTypeSize, holdsPreparing: Bool) async {
            earsBox.current = TestEars()
            draft.text = ""
            frames.each = [:]
            ears.holdsPermission = holdsPreparing
            @Bindable var draft = draft
            let ears = ears
            let frames = frames
            let height: CGFloat = size.isAccessibilitySize ? 420 : 220
            let box = MessageBox(
                conversation: "forge", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop", startCall: {}, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }, opensListening: true, bar: true))
            .environment(\.dynamicTypeSize, size)
            .environment(\.testFrames) { frames.each[$0] = $1 }
            .onGeometryChange(for: CGRect.self) {
                $0.frame(in: .global)
            } action: {
                frames.each["box"] = $0
            }
            host.rootView = AnyView(box.frame(width: 378, height: height, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: 378, height: height)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
            await settle { frames.each["fill"] != nil && frames.each["cancel"] != nil }
        }

        /// The first layout that has the take's row: no wait for the 0.25 s motion.
        private func firstTakeLayout() async throws {
            await settle { frames.each["fill"] != nil && frames.each["cancel"] != nil }
            host.layoutSubtreeIfNeeded()
            try #require(frames.each["fill"] != nil, "no fill in \(frames.each.keys.sorted())")
        }

        /// (a) the dots inside the box, (b) on the buttons' centre line, (c) the caption clear of ✕.
        private func expectTheTakeInTheBox(
            sourceLocation: SourceLocation = #_sourceLocation
        ) throws {
            let shown = frames.each
            let box = try #require(shown["box"], "no box in \(shown.keys.sorted())", sourceLocation: sourceLocation)
            let fill = try #require(shown["fill"], "no fill in \(shown.keys.sorted())", sourceLocation: sourceLocation)
            #expect(box.contains(fill), "dots \(fill) outside the box \(box)", sourceLocation: sourceLocation)
            let buttons = try ["cancel", "mic", "send"].map {
                try #require(shown[$0], "no \($0) in \(shown.keys.sorted())", sourceLocation: sourceLocation)
            }
            let line = buttons.map(\.midY).reduce(0, +) / CGFloat(buttons.count)
            #expect(
                abs(fill.midY - line) < 1, "dots \(fill) off the buttons' line \(line) \(buttons)",
                sourceLocation: sourceLocation)
            if let hint = shown["hint"], let cancel = shown["cancel"] {
                #expect(
                    !hint.intersects(cancel), "caption \(hint) under ✕ \(cancel)", sourceLocation: sourceLocation)
            }
        }

        /// After the tap's first layout, while preparing, and while a gateway that can't stream
        /// listens: the dots stay in the box on the buttons' line, the caption stays off ✕, and
        /// the box is as tall preparing as listening with the hint.
        @Test(arguments: [DynamicTypeSize.large, .accessibility1])
        func aTakesStartKeepsTheDotsInTheBox(size: DynamicTypeSize) async throws {
            await openTaking(size: size, holdsPreparing: true)
            try await firstTakeLayout()
            try expectTheTakeInTheBox()
            let preparing = try #require(frames.each["box"]).height
            try #require(frames.each["hint"] != nil, "no Preparing caption")
            ears.answerPermission()
            await settle { ears.began }
            try #require(ears.began, "the box didn't start listening")
            ears.cannotStream()
            await settle { frames.each["hint"] != nil }
            try expectTheTakeInTheBox()
            let listening = try #require(frames.each["box"]).height
            #expect(preparing == listening, "preparing \(preparing) listening \(listening)")
        }

        /// A gateway that streams: live words above the row, the dots still in the box.
        @Test(arguments: [DynamicTypeSize.large, .accessibility1])
        func streamedWordsKeepTheDotsInTheBox(size: DynamicTypeSize) async throws {
            await openTaking(size: size, holdsPreparing: false)
            try await firstTakeLayout()
            try expectTheTakeInTheBox()
            await settle { ears.began }
            ears.live("check the backups")
            await settle { draft.text == "check the backups" }
            try expectTheTakeInTheBox()
            try await poll("the hint to go once the words arrive") { frames.each["hint"] == nil }
        }

        @Test func aTakesRowIsCancelYourVoiceStopAndSend() async throws {
            try await listening()
            try await expectTheRow()
            ears.live("check the backups")
            await settle { draft.text == "check the backups" }
            try await expectTheRow()
        }

        /// Past three lines the box shows the newest, every line laid out and the field's bottom in
        /// view, not its first three.
        @Test func pastThreeLinesTheNewestShow() async throws {
            try await listening()
            let three = try #require(await shown()["field"]).height
            ears.live(
                Array(repeating: "check the backups before the release goes out", count: 8).joined(separator: " "))
            await settle { !draft.text.isEmpty }
            let shown = await shown()
            let field = try #require(shown["field"]), words = try #require(shown["words"])
            #expect(words.height > field.height + 20, "\(words) \(field)")
            #expect(abs(words.maxY - field.maxY) < 0.5, "\(words) \(field)")
            #expect(field.height > three * 2, "\(field) against one line's \(three)")
            try await expectTheRow()
        }

        /// The idle row after the gateway fails, with Try Again under it and no Use On-device; then
        /// Try Again brings the take's row back.
        @Test func tryAgainBringsTheTakesRowBack() async throws {
            try await listening(after: "Note:")
            // Send: Return, in the field the take took the focus from.
            try KeyWindow.refocusField(in: window)
            try KeyWindow.press(.standard, in: window)
            await settle { ears.transcripts == 1 }
            try #require(ears.transcripts == 1, "Send didn't stop the recording")
            ears.fails()
            let again = String(localized: "Try Again")
            await settle { frames.each[again] != nil }
            var now = await shown()
            let retry = try #require(now[again], "\(now.keys.sorted())")
            #expect(now[String(localized: "Use On-device")] == nil)
            #expect(now["cancel"] == nil)
            let mic = try #require(now["mic"])
            #expect(retry.minY >= mic.maxY)
            try click(again)
            await settle { ears.transcripts == 2 }
            try #require(ears.transcripts == 2, "Try Again didn't run")
            try await expectTheRow()
            now = await shown()
            #expect(now[again] == nil)
            // The words land and the take is over: so is the bar, its ✕ and its voice gone.
            ears.hears("check the backups.")
            await settle { draft.text == "Note: check the backups." && frames.each["cancel"] == nil }
            #expect(draft.text == "Note: check the backups.")
            #expect(frames.each["cancel"] == nil)
            #expect(frames.each["fill"] == nil)
        }

        /// After Stop, the typing box takes its final height before the field asks for the keys.
        /// Asking while the dictation bar is still drawn grows the box mid-rise, and the first
        /// line of a wrapping draft is cut under the usage banner.
        @Test func stopAsksForTheKeysOnlyAfterTheTypingBoxHasItsHeight() async throws {
            earsBox.current = TestEars()
            draft.text = ""
            frames.each = [:]
            @Bindable var draft = draft
            let ears = ears
            let frames = frames
            let box = MessageBox(
                conversation: "forge", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop", startCall: {}, opensForTyping: true, send: { _ in }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }, opensListening: true, bar: true))
            .environment(\.testFrames) { frames.each[$0] = $1 }
            .onGeometryChange(for: CGRect.self) {
                $0.frame(in: .global)
            } action: {
                frames.each["box"] = $0
            }
            host.rootView = AnyView(box.frame(width: 378, height: 280, alignment: .bottom))
            host.frame = NSRect(x: 0, y: 0, width: 378, height: 280)
            window.setFrame(NSRect(x: -10_000, y: -10_000, width: 378, height: 280), display: false)
            window.contentView = host
            window.makeKeyAndOrderFront(nil)
            await settle { ears.began && frames.each["mic"] != nil }
            try #require(ears.began, "the box didn't start listening")
            try click("mic")
            await settle { ears.transcripts == 1 }
            try #require(ears.transcripts == 1, "Stop didn't ask for the transcript")
            let words = "Can you check whether last night's backup finished?"
            ears.hears(words)
            await settle { draft.text == words }
            try #require(draft.text == words, "the words didn't land")

            var askedWhileBarDrawn = false
            var askedAt: CGFloat?
            try await poll(
                "the field to take the keys after Stop",
                step: { host.layoutSubtreeIfNeeded() },
                seen: {
                    "fill=\(frames.each["fill"] != nil) height=\(frames.each["box"]?.height ?? -1) first=\(String(describing: window.firstResponder))"
                },
                until: {
                    let fieldHasKeys = window.firstResponder is NSTextView
                    if fieldHasKeys, frames.each["fill"] != nil { askedWhileBarDrawn = true }
                    if fieldHasKeys, askedAt == nil { askedAt = frames.each["box"]?.height }
                    return fieldHasKeys
                })
            #expect(!askedWhileBarDrawn, "the keys were asked for while the dictation bar still drew")
            let typing = try #require(frames.each["box"]?.height, "no box height")
            #expect(askedAt == typing, "the keys were asked for at height \(askedAt as Any), typing height \(typing)")
            #expect(frames.each["fill"] == nil, "the dictation bar was still drawn when the keys were asked for")
        }
    }
#endif
