#if os(macOS)
    import Foundation
    import HermesKit
    import Testing

    @testable import UsualUI

    /// What the iPhone's dictation bar asks of a take: Stop raises the keys once the words are in
    /// and never otherwise, a gateway that can't stream says so, and Try Again sends the kept
    /// recording to the gateway once more.
    @MainActor struct DictationBarTakeTests {
        private let ears = TestEars()
        private let dictation = Dictation()
        private let box = TestBox()

        /// What Send sent, in order: `true` queued.
        @MainActor final class Sent {
            var each: [Bool] = []
            /// The box as each went, and whether the bar was drawn (`DictationBar.draws`) as the
            /// words landed.
            var boxes: [String] = []
            var drawnAsWordsLanded: [Bool] = []
        }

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

        /// The words land with the take still drawn: it ends when the keys are up, in their
        /// animation, so the box changes once.
        @Test func stopWaitsForTheKeysOnceTheGatewaysWordsLand() async throws {
            dictation.endMotion = .smooth(duration: 0.25)
            try await listening()
            dictation.stopToEdit()
            #expect(dictation.state == .transcribing)
            #expect(!dictation.awaitsKeys)
            ears.hears("Check the backups.")
            await turns { dictation.awaitsKeys }
            #expect(box.text == "Check the backups.")
            #expect(dictation.awaitsKeys)
            #expect(dictation.state == .transcribing)
            dictation.keysUp()
            #expect(dictation.state == .idle)
            #expect(!dictation.awaitsKeys)
        }

        @Test func stopWaitsForTheKeysOnDeviceAndTheRecognizersEndDoesntEndIt() async throws {
            let box = box
            let recognizer = OnDeviceFake()
            dictation.permission = { nil }
            dictation.recognizer = { recognizer.start($0) }
            await dictation.start(after: "", current: { box.text }, update: { box.text = $0 })?.value
            recognizer.callbacks?.onText("Ship it", false)
            dictation.stopToEdit()
            #expect(dictation.awaitsKeys)
            recognizer.callbacks?.onEnd(nil)
            #expect(dictation.awaitsKeys)
            #expect(dictation.isActive)
            dictation.keysUp()
            #expect(dictation.state == .idle)
            #expect(box.text == "Ship it")
        }

        @Test func aFailureAfterStopLeavesTheKeysDown() async throws {
            try await listening()
            dictation.stopToEdit()
            // Asked first: an answer given before it's asked would answer every ask after.
            await turns { ears.transcripts == 1 }
            ears.fails()
            await turns { dictation.keptRecording }
            #expect(!dictation.awaitsKeys)
            // Try Again's words land without raising them either: the mark went with the failure.
            dictation.transcribeAgain()
            ears.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(box.text == "Ship it.")
            #expect(!dictation.awaitsKeys)
        }

        @Test func sendCancelAndLeavingNeverRaiseTheKeys() async throws {
            try await listening()
            dictation.sendOnceHeard { _ in }
            ears.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(!dictation.awaitsKeys)

            // Stop, then Send while it transcribes: it sends, and the keys stay down.
            let second = TestEars()
            let box = box
            dictation.start(after: "", ears: second, current: { box.text }, update: { box.text = $0 })
            await turns { second.began }
            dictation.stopToEdit()
            dictation.sendOnceHeard { _ in }
            second.hears("Ship it.")
            await turns { dictation.state == .idle }
            #expect(!dictation.awaitsKeys)

            for end in [{ dictation.cancel() }, { dictation.leave() }] {
                let ears = TestEars()
                dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
                await turns { ears.began }
                dictation.stopToEdit()
                end()
                ears.hears("Ship it.")
                await turns()
                #expect(!dictation.awaitsKeys)
            }
        }

        /// While the take waits for the keys, Send, ✕ and leaving each end it at once: nothing
        /// is left waiting on keys that won't come.
        @Test func whatActsWhileWaitingForTheKeysEndsTheWait() async throws {
            let box = box
            let ends: [(String, @MainActor () -> Void)] = [
                ("cancel", { dictation.cancel() }), ("leave", { dictation.leave() }),
            ]
            for (_, end) in ends {
                let ears = TestEars()
                box.text = ""
                dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
                await turns { ears.began }
                dictation.stopToEdit()
                ears.hears("Ship it.")
                await turns { dictation.awaitsKeys }
                end()
                #expect(dictation.state == .idle)
                #expect(!dictation.awaitsKeys)
            }
            let ears = TestEars()
            box.text = ""
            dictation.start(after: "", ears: ears, current: { box.text }, update: { box.text = $0 })
            await turns { ears.began }
            dictation.stopToEdit()
            ears.hears("Ship it.")
            await turns { dictation.awaitsKeys }
            let sent = Sent()
            dictation.sendOnceHeard { sent.each.append($0) }
            #expect(sent.each == [false])
            #expect(dictation.state == .idle)
            #expect(box.text == "Ship it.")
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

        /// On the bar (`endMotion`), Try Again's take is over as its words come: they land in the
        /// idle box, so it changes height once, and the bar is gone with the take.
        @Test func onTheBarTryAgainsWordsLandOnceTheTakeHasEnded() async throws {
            let seen = Sent()
            let box = box
            let dictation = dictation
            dictation.endMotion = .smooth(duration: 0.25)
            box.text = "Note:"
            dictation.start(
                after: "Note:", ears: ears, current: { box.text },
                update: {
                    seen.drawnAsWordsLanded.append(DictationBar.draws(bar: true, dictation))
                    box.text = $0
                })
            await turns { ears.began }
            dictation.stop()
            await turns { ears.transcripts == 1 }
            ears.fails()
            await turns { dictation.keptRecording }
            dictation.transcribeAgain()
            #expect(DictationBar.draws(bar: true, dictation))
            await turns { ears.transcripts == 2 }
            ears.hears("check the backups.")
            await turns { box.text == "Note: check the backups." }
            #expect(seen.drawnAsWordsLanded == [false])
            #expect(dictation.state == .idle)
            #expect(!DictationBar.draws(bar: true, dictation))
            #expect(!dictation.awaitsKeys)
        }

        /// What waits on the words gets them in the take, on the bar too: Send while Try Again
        /// runs sends them.
        @Test func onTheBarSendDuringTryAgainSendsItsWords() async throws {
            dictation.endMotion = .smooth(duration: 0.25)
            try await gatewayFailed()
            dictation.transcribeAgain()
            let sent = Sent()
            let box = box
            dictation.sendOnceHeard { _ in sent.boxes.append(box.text) }
            await turns { ears.transcripts == 2 }
            ears.hears("check the backups.")
            await turns { dictation.state == .idle }
            #expect(sent.boxes == ["Note: check the backups."])
            #expect(!DictationBar.draws(bar: true, dictation))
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

        /// Send while Try Again runs: the words land and go, once, as Send does after Stop.
        @Test func sendDuringTryAgainSendsTheWordsOnce() async throws {
            try await gatewayFailed()
            dictation.transcribeAgain()
            let sent = Sent()
            dictation.sendOnceHeard { sent.each.append($0) }
            dictation.sendOnceHeard { sent.each.append($0) }
            await turns { ears.transcripts == 2 }
            ears.hears("check the backups.")
            await turns { dictation.state == .idle }
            #expect(sent.each == [false])
            #expect(box.text == "Note: check the backups.")
        }

        /// A recording too long for the gateway fails the same way every time: no Try Again, and
        /// Dismiss is the way out.
        @Test func aRecordingTooLongOffersNoTryAgain() async throws {
            try await listening()
            dictation.stop()
            await turns { ears.transcripts == 1 }
            ears.fails(with: GatewayRecording.Problem(message: "That recording is too long for the gateway."))
            await turns { dictation.keptRecording }
            #expect(dictation.keptRecording)
            #expect(!dictation.retriable)
            dictation.transcribeAgain()
            #expect(ears.transcripts == 1)
            #expect(dictation.keptRecording)
        }

        @Test func aGatewayErrorCanBeTriedAgain() async throws {
            try await gatewayFailed()
            #expect(dictation.retriable)
            #expect(Dictation.canTryAgain(after: GatewayError.http(status: 500, message: "stt broke")))
            #expect(!Dictation.canTryAgain(after: CocoaError(.fileReadNoSuchFile)))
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
