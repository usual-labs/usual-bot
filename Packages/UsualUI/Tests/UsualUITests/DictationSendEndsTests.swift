#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    /// However a recording ends while Send waits for its words, the wait ends with it: the message
    /// goes once the words are in, or stays unsent, and Send is usable again.
    @MainActor struct DictationSendEndsTests {
        private let ears = TestEars()
        private let dictation = Dictation()
        private let box = TestBox()

        private func listening(after text: String = "") async throws {
            box.text = text
            let box = box
            dictation.start(after: text, ears: ears, current: { box.text }, update: { box.text = $0 })
            await turns { ears.began }
            try #require(dictation.state == .listening)
        }

        private func turns(until done: () -> Bool = { false }) async {
            for _ in 0..<400 where !done() { await Task.yield() }
            for _ in 0..<20 { await Task.yield() }
        }

        /// The gateway fails, and the recording is kept for On-device.
        private func gatewayFailed() async throws {
            try await listening()
            dictation.stop()
            ears.fails()
            await turns { dictation.canUseOnDevice }
            try #require(dictation.canUseOnDevice)
        }

        @Test func sendDuringUseOnDeviceSendsOnceTheWordsLand() async throws {
            try await gatewayFailed()
            let words = Answer()
            dictation.permission = { nil }
            dictation.recognizeFile = { _ in try await words.wait() }
            dictation.useOnDevice()
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            #expect(dictation.state == .transcribing)
            await turns { words.asked }
            words.give("Ship it.")
            await turns { !sent.isEmpty }
            #expect(sent == ["Ship it."])
            #expect(dictation.sending == nil)
        }

        @Test func useOnDeviceRefusedLeavesSendUsable() async throws {
            try await gatewayFailed()
            dictation.permission = { "Turn on Speech Recognition" }
            dictation.useOnDevice()
            var sent = 0
            dictation.sendOnceHeard { _ in sent += 1 }
            await turns { dictation.sending == nil }
            #expect(dictation.sending == nil)
            #expect(sent == 0)
            #expect(dictation.state == .denied("Turn on Speech Recognition"))
            // The next dictation sends.
            dictation.dismissProblem()
            let next = TestEars()
            let box = box
            dictation.start(after: "", ears: next, current: { box.text }, update: { box.text = $0 })
            await turns { next.began }
            var later: [String] = []
            dictation.sendOnceHeard { _ in later.append(box.text) }
            next.hears("Ship it.")
            await turns { !later.isEmpty }
            #expect(later == ["Ship it."])
        }

        @Test func aNewDictationClearsALeftoverWait() async throws {
            try await listening()
            dictation.sendOnceHeard { _ in }
            // Left mid-wait without `leave`, as a box that went away would.
            dictation.cancel()
            #expect(dictation.sending == nil)
            try await listening()
            #expect(dictation.sending == nil)
        }

        @Test func leavingDuringTheWaitSendsNothingAndTheWordsStayInTheDraft() async throws {
            try await listening(after: "Note:")
            ears.live("check the backups")
            var sent = 0
            dictation.sendOnceHeard { _ in sent += 1 }
            dictation.leave()
            #expect(dictation.sending == nil)
            ears.hears("check the backups tonight.")
            await turns { box.text.hasSuffix("tonight.") }
            #expect(sent == 0)
            #expect(box.text == "Note: check the backups tonight.")
        }

        @Test func aPermissionRefusalSendsNothing() async throws {
            ears.problem = "Turn on the microphone"
            let box = box
            dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
            await turns { dictation.state != .starting }
            #expect(dictation.state == .denied("Turn on the microphone"))
            var sent = 0
            dictation.sendOnceHeard { _ in sent += 1 }
            #expect(sent == 0)
            #expect(dictation.sending == nil)
        }

        @Test func sendWhileStillAskingSendsWhatsThereOnce() async throws {
            // Pressed before the microphone's answer: nothing was heard yet, and the wait ends.
            let box = box
            box.text = "Note"
            dictation.start(after: "Note", ears: ears, current: { box.text }, update: { box.text = $0 })
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            #expect(sent == ["Note"])
            #expect(dictation.sending == nil)
            await turns()
            #expect(!ears.began)
        }

        @Test func onDeviceSendsWhatItHasWhenItsLastWordsDontCome() async throws {
            let recognizer = OnDeviceFake()
            try await onDevice(recognizer)
            dictation.settleWait = .zero
            recognizer.callbacks?.onText("Ship it", false)
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            #expect(dictation.state == .transcribing)
            await turns { !sent.isEmpty }
            #expect(sent == ["Ship it"])
            #expect(dictation.state == .idle)
        }

        @Test func onDeviceEndingInsideStopLeavesNoSpinner() async throws {
            let recognizer = OnDeviceFake()
            try await onDevice(recognizer)
            recognizer.callbacks?.onText("Ship it", false)
            recognizer.endsOnStop = "Ship it."
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            #expect(sent == ["Ship it."])
            #expect(dictation.state == .idle)
            await turns()
            #expect(dictation.state == .idle)
            #expect(sent.count == 1)
        }

        /// Push-to-talk's let go, and the tap that can follow it: one message.
        @Test func pushToTalkLetGoSendsOneMessage() async throws {
            try await listening()
            ears.live("Ship it")
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            ears.hears("Ship it.")
            await turns { !sent.isEmpty }
            await turns()
            #expect(sent == ["Ship it."])
        }

        private func onDevice(_ recognizer: OnDeviceFake) async throws {
            box.text = ""
            let box = box
            dictation.permission = { nil }
            dictation.recognizer = { recognizer.start($0) }
            await dictation.start(after: "", current: { box.text }, update: { box.text = $0 })?.value
            try #require(dictation.state == .listening)
        }
    }

    /// An answer a test gives when it says.
    @MainActor private final class Answer {
        private var waiting: CheckedContinuation<String, any Error>?
        private(set) var asked = false

        func wait() async throws -> String {
            asked = true
            return try await withCheckedThrowingContinuation { waiting = $0 }
        }

        func give(_ words: String) {
            waiting?.resume(returning: words)
            waiting = nil
        }
    }
#endif
