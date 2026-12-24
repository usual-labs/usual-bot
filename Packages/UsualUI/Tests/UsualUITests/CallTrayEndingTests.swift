#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// How a Mac call ends: its line goes to its own chat however it ends, nothing starts after a
    /// hang-up, and a pointer the tray slid things under presses nothing until it moves.
    @MainActor struct CallTrayEndingTests {
        typealias FakeCall = CallTrayTests.FakeCall

        private func calls(_ thread: ChatThread) -> Int {
            thread.state.items.count { if case .voiceCall = $0.content { true } else { false } }
        }

        @MainActor @Observable final class Pane {
            var chat: FakeCall
            var calling = true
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
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<8 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        @Test func aCallEndedBySwitchingChatsLeavesItsLineInItsOwnChat() {
            let forge = FakeCall(phase: .starting, chat: "forge")
            let ops = FakeCall(phase: .starting, chat: "ops")
            let pane = Pane(forge)
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 768, height: 400), styleMask: [.borderless], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: SwitchingBox(pane: pane).frame(width: 768, height: 400))
            settle(window)
            #expect(forge.phase == .listening)
            // The pane shows Ops first, then its change of chat ends the call.
            pane.chat = ops
            settle(window)
            pane.calling = false
            settle(window)
            window.contentView = nil
            #expect(calls(forge.thread) == 1)
            #expect(calls(ops.thread) == 0)
            #expect(ops.starts == 0)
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

        // MARK: - The pointer the tray moved things under

        private let box = CGRect(x: 300, y: 16, width: 770, height: 89)

        @Test func aPressAtThePointsThatSlidIsKeptMouseUpAndAll() {
            var hold = PointerHold()
            let onEnd = CGPoint(x: 1051, y: 80)
            hold.begin(pointer: onEnd, region: box.insetBy(dx: 0, dy: -200))
            #expect(hold.isOn)
            var kept = [hold.press(at: onEnd), hold.release()]
            // Again without moving: still kept.
            kept += [hold.press(at: onEnd), hold.release()]
            #expect(kept == [true, true, true, true])
            // Moved: the press goes through and the hold is over.
            let moved = [hold.press(at: CGPoint(x: 1040, y: 80)), hold.release()]
            #expect(moved == [false, false])
            #expect(!hold.isOn)
            let back = hold.press(at: onEnd)
            #expect(!back)
        }

        @Test func aPointerAwayFromWhatSlidIsntHeld() {
            var hold = PointerHold()
            hold.begin(pointer: CGPoint(x: 100, y: 400), region: box)
            #expect(!hold.isOn)
            let pressed = hold.press(at: CGPoint(x: 100, y: 400))
            #expect(!pressed)
        }
    }
#endif
