#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// How a Mac call ends: its line goes to its own chat however it ends, nothing starts after a
    /// hang-up, and a pointer the tray slid things under presses nothing until it moves.
    @MainActor @Suite(.timeLimit(.minutes(6))) struct CallTrayEndingTests {
        typealias FakeCall = CallTrayTests.FakeCall

        private func calls(_ thread: ChatThread) -> Int {
            thread.state.items.count { if case .voiceCall = $0.content { true } else { false } }
        }

        @MainActor @Observable final class Pane {
            var chat: FakeCall
            var calling = true
            /// The chat the box last appeared for, so a wait can see the switch.
            var shown = ""
            init(_ chat: FakeCall) { self.chat = chat }
        }

        /// One box per window, as `ThreadPane` has it: the chat on screen changes under the tray,
        /// then the call ends because of it.
        private struct SwitchingBox: View {
            let pane: Pane

            var body: some View {
                MessageBox(
                    conversation: pane.chat.thread.contactID, text: .constant(""), placeholder: "Ask", isRunning: false,
                    canSend: true, stopLabel: "Stop", inCall: pane.calling,
                    tray: pane.calling
                        ? CallTray(contact: Contact(id: pane.chat.thread.contactID, name: "Bot"), engine: pane.chat)
                        : nil,
                    send: { _ in }, stop: {}
                )
                .onAppear { pane.shown = pane.chat.thread.contactID }
                .onChange(of: pane.chat.thread.contactID) { _, id in pane.shown = id }
            }
        }

        private func wait(
            _ window: NSWindow, _ what: String, sourceLocation: SourceLocation = #_sourceLocation,
            until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { window.contentView?.layoutSubtreeIfNeeded() }, until: done
            )
        }

        @Test(arguments: [false, true])
        func aCallEndedBySwitchingChatsLeavesItsLineInItsOwnChat(replying: Bool) async throws {
            let forge = FakeCall(phase: .starting, chat: "forge")
            // A reply running in the call's chat, as Ops's long turn in the demo.
            if replying { forge.thread.state.sendLocally("Find what's filling the disk") }
            let ops = FakeCall(phase: .starting, chat: "ops")
            let pane = Pane(forge)
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 768, height: 400), styleMask: [.borderless], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: SwitchingBox(pane: pane).frame(width: 768, height: 400))
            try await wait(window, "Forge's call to come up") { forge.phase == .listening }
            #expect(forge.phase == .listening)
            // The pane shows Ops first, then its change of chat ends the call.
            pane.chat = ops
            try await wait(window, "the pane showing Ops") { pane.shown == "ops" }
            pane.calling = false
            try await wait(window, "Forge's call line") { calls(forge.thread) == 1 }
            window.contentView = nil
            #expect(calls(forge.thread) == 1)
            #expect(calls(ops.thread) == 0)
            #expect(ops.starts == 0)
        }

        /// The box as `ThreadPane` shows it: only while the chat is ready.
        @MainActor @Observable final class FailingPane {
            let chat: FakeCall
            var calling = true
            var ready = true
            /// The box is on screen again after the chat came back.
            var back = false
            init(_ chat: FakeCall) { self.chat = chat }
        }

        private struct FailingBox: View {
            let pane: FailingPane

            var body: some View {
                if pane.ready {
                    MessageBox(
                        conversation: pane.chat.thread.contactID, text: .constant(""), placeholder: "Ask",
                        isRunning: false, canSend: true, stopLabel: "Stop", inCall: pane.calling,
                        tray: pane.calling
                            ? CallTray(contact: Contact(id: pane.chat.thread.contactID, name: "Bot"), engine: pane.chat)
                            : nil,
                        send: { _ in }, stop: {}
                    )
                    .onAppear { pane.back = true }
                }
            }
        }

        /// The chat fails mid-call (its sign-in gone): the box goes and the call ends with it. Its
        /// coming back starts no call by itself.
        @Test func aChatThatFailsMidCallDoesntCallAgainWhenItsBack() async throws {
            let call = FakeCall(phase: .starting)
            let pane = FailingPane(call)
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 768, height: 400), styleMask: [.borderless], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: FailingBox(pane: pane).frame(width: 768, height: 400))
            try await wait(window, "the call to start") { call.starts == 1 }
            #expect(call.starts == 1)
            pane.ready = false
            pane.calling = CallTray.goesOn(pane.calling, chatReady: false)
            try await wait(window, "the call's line once the chat failed") { calls(call.thread) == 1 }
            pane.back = false
            pane.ready = true
            pane.calling = CallTray.goesOn(pane.calling, chatReady: true)
            try await wait(window, "the chat's box back") { pane.back }
            window.contentView = nil
            #expect(!pane.calling)
            #expect(call.starts == 1)
            #expect(calls(call.thread) == 1)
        }

        /// Ended by End while a reply runs: the line is there at once, before the reply's rows.
        @Test func aCallEndedDuringAReplyShowsItsLineAtOnce() {
            let call = FakeCall(phase: .listening)
            call.thread.state.sendLocally("Find what's filling the disk")
            let session = CallSession(engine: call)
            let up = Date(timeIntervalSinceReferenceDate: 0)
            session.hooks.now = { up }
            session.phaseChanged(.listening)
            session.hooks.now = { up.addingTimeInterval(13) }
            session.finish()
            #expect(calls(call.thread) == 1)
        }

        /// The gateway answering slowly, as Hermes's status route can.
        @MainActor final class Gate {
            private var waiting: CheckedContinuation<Void, Never>?
            var isWaiting: Bool { waiting != nil }
            func wait() async { await withCheckedContinuation { waiting = $0 } }
            func open() {
                waiting?.resume()
                waiting = nil
            }
        }

        private func slowSession(_ gate: Gate, made: FakeCall) -> CallSession {
            let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
            session.hooks.choice = { "gpt-live" }
            session.hooks.liveStatus = {
                await gate.wait()
                return VoiceLiveStatus(mode: "gpt-live", available: true)
            }
            session.hooks.engine = { _ in made }
            return session
        }

        @Test func endingWhileTheGatewayAnswersStartsNothing() async {
            let gate = Gate()
            let made = FakeCall(phase: .starting)
            let session = slowSession(gate, made: made)
            let begun = Task { await session.begin() }
            while !gate.isWaiting { await Task.yield() }
            #expect(session.hangUp() == nil)
            gate.open()
            _ = await begun.value
            #expect(made.starts == 0)
            #expect(!(session.call === made))
            #expect(session.call.phase == .ended)
        }

        @Test func endingWhileANewEngineWaitsStartsNothing() async {
            let gate = Gate()
            let made = FakeCall(phase: .starting)
            let session = slowSession(gate, made: made)
            let restarted = Task { await session.restart() }
            while !gate.isWaiting { await Task.yield() }
            _ = session.hangUp()
            gate.open()
            _ = await restarted.value
            #expect(made.starts == 0)
            #expect(session.call.phase == .ended)
            // Not `useOnDevice` here: should its guard ever go, it would start a real microphone.
        }

        /// The engine setting changes to GPT-Live while the gateway is slow to say whether it can
        /// run, then to On-device, which starts at once: only the newer engine may be left on.
        @Test func twoRestartsThatOverlapLeaveOneEngineOn() async {
            let gate = Gate()
            let live = FakeCall(phase: .starting)
            let onDevice = FakeCall(phase: .starting)
            let session = CallSession(thread: ChatThread(contactID: "forge") { nil }, profile: "forge")
            var choice = "gpt-live"
            session.hooks.choice = { choice }
            session.hooks.liveStatus = {
                await gate.wait()
                return VoiceLiveStatus(mode: "gpt-live", available: true)
            }
            session.hooks.engine = { engine in
                if case .gptLive = engine { return live }
                return onDevice
            }
            let first = Task { await session.restart() }
            while !gate.isWaiting { await Task.yield() }
            choice = "apple"
            _ = await session.restart()
            gate.open()
            _ = await first.value
            let on = [live, onDevice].filter { $0.phase == .listening }
            #expect(on.count == 1)
            #expect(session.call === onDevice)
            _ = session.hangUp()
            #expect([live, onDevice].allSatisfy { $0.phase != .listening })
        }

        // MARK: - The pointer the tray moved things under

        private let box = CGRect(x: 300, y: 16, width: 770, height: 89)

        private let onEnd = CGPoint(x: 1051, y: 80)
        private let start = Date(timeIntervalSinceReferenceDate: 0)
        private var until: Date { start.addingTimeInterval(0.75) }

        /// One accidental second click while things slide: that one is dropped, mouse-up and all,
        /// and the next works, however soon.
        @Test func onlyOnePressAtTheStillPointIsKept() {
            var hold = PointerHold()
            hold.begin(pointer: onEnd, region: box, until: until)
            #expect(hold.isOn)
            var kept = [hold.press(at: onEnd, plain: true, now: start), hold.release()]
            kept += [hold.press(at: onEnd, plain: true, now: start), hold.release()]
            #expect(kept == [true, true, false, false])
            #expect(!hold.isOn)
        }

        @Test func theHoldEndsByItselfAfterTheSlideAndAClick() {
            var hold = PointerHold()
            hold.begin(pointer: onEnd, region: box, until: until)
            let late = hold.press(at: onEnd, plain: true, now: until)
            #expect(!late)
            #expect(!hold.isOn)
        }

        /// A right-click, a Ctrl-click or a press elsewhere goes through, and ends the hold.
        @Test func onlyAPlainLeftPressAtTheStillPointIsKept() {
            for (point, plain) in [(onEnd, false), (CGPoint(x: 1040, y: 80), true)] {
                var hold = PointerHold()
                hold.begin(pointer: onEnd, region: box, until: until)
                let first = hold.press(at: point, plain: plain, now: start)
                let then = hold.press(at: onEnd, plain: true, now: start)
                #expect(!first && !then)
            }
        }

        /// A drag from the kept press gets its mouse-down back: it starts as any drag would.
        @Test func aDragFromTheKeptPressGetsItsPressBack() {
            var hold = PointerHold()
            hold.begin(pointer: onEnd, region: box, until: until)
            let kept = hold.press(at: onEnd, plain: true, now: start)
            let replay = hold.dragged(to: CGPoint(x: onEnd.x + 5, y: onEnd.y))
            let up = hold.release()
            #expect(kept && replay == .replay && !up)
            #expect(!hold.isOn)
        }

        /// A click moves a point or two as the hand presses: AppKit calls that a drag. It's still
        /// the click dropped, mouse-up and all, not a drag to give back.
        @Test func aClickThatMovesAPointIsStillDropped() {
            var hold = PointerHold()
            hold.begin(pointer: onEnd, region: box, until: until)
            let kept = hold.press(at: onEnd, plain: true, now: start)
            let moves = [
                hold.dragged(to: CGPoint(x: onEnd.x + 1, y: onEnd.y)),
                hold.dragged(to: CGPoint(x: onEnd.x + 2, y: onEnd.y + 2)),
            ]
            let up = hold.release()
            #expect(kept && moves == [.held, .held] && up)
            #expect(!hold.isOn)
            var none = PointerHold()
            #expect(none.dragged(to: onEnd) == .notKept)
        }

        @Test func aPointerAwayFromWhatSlidIsntHeld() {
            var hold = PointerHold()
            hold.begin(pointer: CGPoint(x: 100, y: 400), region: box, until: until)
            #expect(!hold.isOn)
            let pressed = hold.press(at: CGPoint(x: 100, y: 400), plain: true, now: start)
            #expect(!pressed)
        }
    }
#endif
