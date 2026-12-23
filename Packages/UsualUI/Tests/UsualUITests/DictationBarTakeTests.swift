#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    /// What the iPhone's dictation bar asks of a take: Stop raises the keys once the words are in
    /// and never otherwise, a gateway that can't stream says so, and Try Again sends the kept
    /// recording to the gateway once more.
    @MainActor struct DictationBarTakeTests {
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

        // MARK: Stop raises the keys once the words are in

        @Test func stopEditsOnceTheGatewaysWordsLand() async throws {
            try await listening()
            dictation.stopToEdit()
            #expect(dictation.state == .transcribing)
            #expect(dictation.readyToEdit == 0)
            ears.hears("Check the backups.")
            await turns { dictation.state == .idle }
            #expect(box.text == "Check the backups.")
            #expect(dictation.readyToEdit == 1)
        }

        @Test func stopEditsAtOnceOnDevice() async throws {
            let box = box
            let recognizer = OnDeviceFake()
            dictation.permission = { nil }
            dictation.recognizer = { recognizer.start($0) }
            await dictation.start(after: "", current: { box.text }, update: { box.text = $0 })?.value
            recognizer.callbacks?.onText("Ship it", false)
            dictation.stopToEdit()
            #expect(dictation.state == .idle)
            #expect(dictation.readyToEdit == 1)
        }

        @Test func aFailureAfterStopLeavesTheKeysDown() async throws {
            try await listening()
            dictation.stopToEdit()
            // Asked first: an answer given before it's asked would answer every ask after.
            await turns { ears.transcripts == 1 }
            ears.fails()
            await turns { dictation.keptRecording }
            #expect(dictation.readyToEdit == 0)
            // Try Again's words land without raising them either: the mark went with the failure.
            dictation.transcribeAgain()
            ears.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(box.text == "Ship it.")
            #expect(dictation.readyToEdit == 0)
        }

        @Test func sendCancelAndLeavingNeverRaiseTheKeys() async throws {
            try await listening()
            dictation.sendOnceHeard { _ in }
            ears.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(dictation.readyToEdit == 0)

            // Stop, then Send while it transcribes: it sends, and the keys stay down.
            let second = TestEars()
            let box = box
            dictation.start(after: "", ears: second, current: { box.text }, update: { box.text = $0 })
            await turns { second.began }
            dictation.stopToEdit()
            dictation.sendOnceHeard { _ in }
            second.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(dictation.readyToEdit == 0)

            for end in [{ dictation.cancel() }, { dictation.leave() }] {
                let ears = TestEars()
                dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
                await turns { ears.began }
                dictation.stopToEdit()
                end()
                ears.hears("Ship it.")
                await turns()
                #expect(dictation.readyToEdit == 0)
            }
        }

        // MARK: Live words

        @Test func aGatewayThatCantStreamSaysSo() async throws {
            try await listening()
            #expect(dictation.wordsLive == nil)
            ears.cannotStream()
            #expect(dictation.wordsLive == false)
            // The next take starts unknown again.
            dictation.cancel()
            try await listening()
            #expect(dictation.wordsLive == nil)
        }

        @Test func onDevicesWordsAreAlwaysLive() async {
            let box = box
            dictation.permission = { nil }
            dictation.recognizer = { OnDeviceFake().start($0) }
            await dictation.start(after: "", current: { box.text }, update: { box.text = $0 })?.value
            #expect(dictation.wordsLive == true)
        }

        // MARK: Try Again

        private func gatewayFailed() async throws {
            try await listening(after: "Note:")
            dictation.stop()
            await turns { ears.transcripts == 1 }
            ears.fails()
            await turns { dictation.keptRecording }
            try #require(dictation.keptRecording)
        }

        @Test func tryAgainPutsTheWordsInTheBoxAndSendsNothing() async throws {
            try await gatewayFailed()
            dictation.transcribeAgain()
            #expect(dictation.state == .transcribing)
            #expect(!dictation.keptRecording)
            await turns { ears.transcripts == 2 }
            #expect(ears.transcripts == 2)
            ears.hears("check the backups.")
            await turns { dictation.state == .idle }
            #expect(box.text == "Note: check the backups.")
            #expect(dictation.sending == nil)
            #expect(ears.closed)
        }

        @Test func aSecondFailureOffersTryAgainAgain() async throws {
            try await gatewayFailed()
            dictation.transcribeAgain()
            await turns { ears.transcripts == 2 }
            ears.fails()
            await turns { dictation.keptRecording }
            #expect(dictation.keptRecording)
            #expect(dictation.state == .failed("The gateway couldn't transcribe that: stt broke"))
            #expect(!ears.closed)
        }

        @Test func cancelAndLeavingDropTheRecording() async throws {
            try await gatewayFailed()
            dictation.transcribeAgain()
            dictation.cancel()
            #expect(ears.closed)
            #expect(dictation.state == .idle)

            let kept = TestEars()
            let box = box
            dictation.start(after: "", ears: kept, current: { box.text }, update: { box.text = $0 })
            await turns { kept.began }
            dictation.stop()
            await turns { kept.transcripts == 1 }
            kept.fails()
            await turns { dictation.keptRecording }
            dictation.leave()
            #expect(kept.closed)
            #expect(!dictation.keptRecording)
        }
    }
#endif
