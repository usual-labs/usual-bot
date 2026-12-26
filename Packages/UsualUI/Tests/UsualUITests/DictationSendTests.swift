#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Send while dictating, in a message box listening through fake ears that hear only what a
    /// test says, when it says it: Send stops the recording, waits for its words and sends once.
    @MainActor @Suite(.serialized) struct DictationSendTests {
        @Observable final class Draft {
            var text = ""
            var sent: [String] = []
        }

        private let draft = Draft()
        private let ears = TestEars()
        private let window = FocusWindow.make(width: 500, height: 160)

        /// Shows a box listening with `text` typed, and waits until it hears.
        private func listening(after text: String = "") async throws {
            draft.text = text
            @Bindable var draft = draft
            let ears = ears
            let box = MessageBox(
                conversation: "forge", text: $draft.text, placeholder: "Message", isRunning: false, canSend: true,
                stopLabel: "Stop", send: { draft.sent.append($0) }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) }
            )
            .environment(\.dictationFake, DictationFake(ears: { ears }))
            _ = try KeyWindow.focusField(in: window, showing: box)
            await settle { ears.began }
            try #require(ears.began, "the box didn't start listening")
        }

        /// Lets the box's tasks run on the main actor, and its view update, until `done` or a
        /// few hundred turns. A run loop nested in the test wouldn't run them: the test holds it.
        private func settle(until done: () -> Bool = { false }) async {
            for _ in 0..<400 where !done() {
                await Task.yield()
                window.contentView?.layoutSubtreeIfNeeded()
            }
            for _ in 0..<20 {
                await Task.yield()
                window.contentView?.layoutSubtreeIfNeeded()
            }
        }

        /// Return in the box's field. The field can lose the keyboard while the test awaits: as
        /// listening lays the box out anew, or to a box in another of the run's windows, none of
        /// them key. So it takes it back first, with nothing in between.
        private func pressReturn() throws {
            try KeyWindow.refocusField(in: window)
            try KeyWindow.press(.standard, in: window)
        }

        @Test func returnWhileListeningSendsTheWordsOnceTheyreIn() async throws {
            try await listening(after: "Note:")
            ears.live("check the backups")
            await settle { draft.text == "Note: check the backups" }
            try pressReturn()
            await settle()
            // The recording stopped, and nothing goes before its last words.
            #expect(ears.ended)
            #expect(draft.sent.isEmpty)
            ears.hears("check the backups tonight.")
            await settle { !draft.sent.isEmpty }
            #expect(draft.sent == ["Note: check the backups tonight."])
            #expect(draft.text.isEmpty)
        }

        @Test func anEmptyBoxSendsWhatYouSay() async throws {
            try await listening()
            try pressReturn()
            await settle()
            ears.hears("Ship it.")
            await settle { !draft.sent.isEmpty }
            #expect(draft.sent == ["Ship it."])
        }

        @Test func nothingHeardInAnEmptyBoxSendsNothing() async throws {
            try await listening()
            try pressReturn()
            await settle()
            ears.hears("")
            await settle { ears.closed }
            #expect(ears.closed)
            #expect(draft.sent.isEmpty)
            #expect(draft.text.isEmpty)
        }

        @Test func aSecondReturnWhileWaitingDoesntSendTwice() async throws {
            try await listening()
            try pressReturn()
            await settle()
            try pressReturn()
            await settle()
            ears.hears("Ship it.")
            await settle { !draft.sent.isEmpty }
            await settle()
            #expect(draft.sent == ["Ship it."])
            #expect(ears.transcripts == 1)
        }
    }

    /// `Dictation.sendOnceHeard`, what Send while dictating does, through fake gateway ears.
    @MainActor struct DictationSendOnceHeardTests {
        private let ears = TestEars()
        private let dictation = Dictation()
        private let box = TestBox()

        /// Listening into the box after `text`, once the ears have begun.
        private func listening(after text: String = "") async throws {
            box.text = text
            let box = box
            dictation.start(after: text, ears: ears, current: { box.text }, update: { box.text = $0 })
            await turns { ears.began }
            try #require(dictation.state == .listening)
        }

        /// Lets the dictation's tasks run, until `done` or a few hundred turns.
        private func turns(until done: () -> Bool = { false }) async {
            for _ in 0..<400 where !done() { await Task.yield() }
            for _ in 0..<20 { await Task.yield() }
        }

        @Test func sendWaitsForTheWordsThenSendsOnce() async throws {
            try await listening(after: "Note:")
            ears.live("check the backups")
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            #expect(dictation.state == .transcribing)
            #expect(sent.isEmpty)
            ears.hears("check the backups tonight.")
            await turns { !sent.isEmpty }
            #expect(sent == ["Note: check the backups tonight."])
            #expect(dictation.state == .idle)
            #expect(dictation.sending == nil)
        }

        @Test func cancelWhileWaitingSendsNothingAndTakesTheWordsOut() async throws {
            try await listening(after: "Note:")
            ears.live("check the backups")
            var sent = 0
            dictation.sendOnceHeard { _ in sent += 1 }
            dictation.cancel()
            ears.hears("check the backups.")
            await turns()
            #expect(sent == 0)
            #expect(box.text == "Note:")
            #expect(dictation.state == .idle)
            #expect(dictation.sending == nil)
        }

        @Test func aFailureLeavesTheWordsUnsent() async throws {
            try await listening()
            ears.live("check the backups")
            var sent = 0
            dictation.sendOnceHeard { _ in sent += 1 }
            ears.fails()
            await turns { dictation.state != .transcribing }
            #expect(sent == 0)
            #expect(box.text == "check the backups")
            if case .failed = dictation.state {} else { Issue.record("not failed: \(dictation.state)") }
            #expect(dictation.sending == nil)
        }

        @Test func nothingHeardEndsQuietly() async throws {
            try await listening()
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            ears.hears("")
            await turns { !sent.isEmpty }
            // The box is asked to send what it has, which is nothing: it sends nothing.
            #expect(sent == [""])
            #expect(dictation.state == .idle)
            #expect(box.text.isEmpty)
        }

        @Test func sendWhileTranscribingSendsOnceTheWordsAreIn() async throws {
            try await listening()
            dictation.stop()
            #expect(dictation.state == .transcribing)
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            ears.hears("Ship it.")
            await turns { !sent.isEmpty }
            #expect(sent == ["Ship it."])
        }

        @Test func aSecondPressDoesntSendTwice() async throws {
            try await listening()
            var sent: [Bool] = []
            dictation.sendOnceHeard { sent.append($0) }
            dictation.sendOnceHeard(queueing: true) { sent.append($0) }
            #expect(dictation.sending == false)
            ears.hears("Ship it.")
            await turns { !sent.isEmpty }
            await turns()
            #expect(sent == [false])
            #expect(ears.transcripts == 1)
        }

        @Test func queueWaitsForTheWordsToo() async throws {
            try await listening()
            var queued: [Bool] = []
            dictation.sendOnceHeard(queueing: true) { queued.append($0) }
            #expect(dictation.sending == true)
            ears.hears("Ship it.")
            await turns { !queued.isEmpty }
            #expect(queued == [true])
        }

        @Test func onDeviceWaitsForTheRecognizersLastWords() async throws {
            box.text = ""
            let box = box
            let recognizer = OnDeviceFake()
            dictation.permission = { nil }
            dictation.recognizer = { recognizer.start($0) }
            await dictation.start(after: "", current: { box.text }, update: { box.text = $0 })?.value
            recognizer.callbacks?.onText("Ship it", false)
            var sent: [String] = []
            dictation.sendOnceHeard { _ in sent.append(box.text) }
            // Its last words are on their way: the row stays, transcribing, until they're in.
            #expect(dictation.state == .transcribing)
            #expect(sent.isEmpty)
            recognizer.callbacks?.onText("Ship it.", false)
            recognizer.callbacks?.onEnd(nil)
            #expect(sent == ["Ship it."])
            #expect(dictation.state == .idle)
        }
    }

    @MainActor final class TestBox {
        var text = ""
    }

    /// Apple's recognizer for a test. With `endsOnStop`, it sends its final words and ends inside
    /// `stop()`, as it can.
    @MainActor final class OnDeviceFake: SpeechRecording {
        var callbacks: SpeechCallbacks?
        var endsOnStop: String?
        func start(_ callbacks: SpeechCallbacks) -> OnDeviceFake {
            self.callbacks = callbacks
            return self
        }
        nonisolated func stop() {
            MainActor.assumeIsolated {
                guard let words = endsOnStop, let callbacks else { return }
                callbacks.onText(words, false)
                callbacks.onEnd(nil)
            }
        }
    }

    /// Gateway dictation's ears for a test: live words and the transcript come when it says.
    @MainActor
    final class TestEars: GatewayEars {
        private var onWords: (@MainActor (String) -> Void)?
        private var answer: CheckedContinuation<String, any Error>?
        private var outcome: Result<String, any Error>?
        private(set) var began = false
        private(set) var ended = false
        private(set) var transcripts = 0
        private(set) var closed = false

        let file = URL(filePath: "/dev/null")

        /// What the microphone's permission says: `nil`, it's on.
        var problem: String?

        /// The microphone's answer waits for `answerPermission`: the take stays starting.
        var holdsPermission = false
        private var permissionAnswer: CheckedContinuation<Void, Never>?

        func permissionProblem() async -> String? {
            if holdsPermission { await withCheckedContinuation { permissionAnswer = $0 } }
            return problem
        }

        func answerPermission() {
            permissionAnswer?.resume()
            permissionAnswer = nil
        }

        private var cantStream: (@MainActor () -> Void)?
        /// A gateway that can't stream may say so inside `begin` itself.
        var saysCantStreamInBegin = false

        func begin(
            onWords: @escaping @MainActor (String) -> Void, onLevel: @escaping @MainActor (Double) -> Void,
            cantStream: @escaping @MainActor () -> Void
        ) {
            self.onWords = onWords
            self.cantStream = cantStream
            began = true
            if saysCantStreamInBegin { cantStream() }
        }

        /// The gateway says it can't stream, before any live words.
        func cannotStream() { cantStream?() }

        func end() { ended = true }

        func transcript() async throws -> String {
            transcripts += 1
            if let outcome { return try outcome.get() }
            return try await withCheckedThrowingContinuation { answer = $0 }
        }

        func release() {}
        func close() { closed = true }

        func live(_ words: String) { onWords?(words) }

        /// The transcript: the final words, empty when nothing was heard.
        func hears(_ words: String) { finish(.success(words)) }

        func fails(with error: any Error = GatewayError.http(status: 500, message: "stt broke")) {
            finish(.failure(error))
        }

        private func finish(_ result: Result<String, any Error>) {
            if let answer {
                self.answer = nil
                answer.resume(with: result)
            } else {
                outcome = result
            }
        }
    }
#endif
