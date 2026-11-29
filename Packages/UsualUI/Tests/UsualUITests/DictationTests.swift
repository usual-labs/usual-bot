import AVFoundation
import HermesKit
import Testing

@testable import UsualUI

struct DictationTests {
    @Test func spokenWordsFollowWhatWasTyped() {
        #expect(Dictation.merge("", "Ship it") == "Ship it")
        #expect(Dictation.merge("/web-research", "Qdrant pricing") == "/web-research Qdrant pricing")
        #expect(Dictation.merge("@atlas ", "check this") == "@atlas check this")
        #expect(Dictation.merge("Draft", "") == "Draft")
    }

    @Test func wordsAfterAPauseFollowTheEarlierOnes() {
        // Apple's recognizer closes an utterance at a pause, then reports only the next one.
        var spoken = Utterances()
        _ = spoken.adding("To be", endsUtterance: false)
        _ = spoken.adding("To be or not to be", endsUtterance: true)
        #expect(spoken.adding("I'm", endsUtterance: false) == "To be or not to be I'm")
        #expect(
            spoken.adding("I'm talking after a while", endsUtterance: true)
                == "To be or not to be I'm talking after a while")
        // The final result repeats the last utterance.
        #expect(
            spoken.adding("I'm talking after a while", endsUtterance: false)
                == "To be or not to be I'm talking after a while")
    }

    @Test func revisionsReplaceTheCurrentUtterance() {
        var spoken = Utterances()
        _ = spoken.adding("Two be or", endsUtterance: false)
        #expect(spoken.adding("To be or not", endsUtterance: false) == "To be or not")
        #expect(spoken.adding("", endsUtterance: false) == "To be or not")
    }

    @Test func aNewUtteranceIsKeptWhenThePauseWasntReported() {
        var spoken = Utterances()
        _ = spoken.adding("I'm talking after a while", endsUtterance: false)
        #expect(spoken.adding("Just", endsUtterance: false) == "I'm talking after a while Just")
    }

    @Test func gatewayWordsReplaceTheLiveOnes() {
        // The box shows "Note: check the" from the stream; the final words take their place.
        #expect(
            GatewayJob.placing("check the backups", prefix: "Note:", now: "Note: check the", sawPartial: true)
                == "Note: check the backups")
    }

    @Test func gatewayWordsWithoutLiveOnesFollowWhatsInTheBoxNow() {
        // Typed while the recording was being transcribed: kept, and the words go after it.
        #expect(
            GatewayJob.placing("check the backups", prefix: "Note:", now: "Note: urgent", sawPartial: false)
                == "Note: urgent check the backups")
    }

    @Test func hearingNothingLeavesTheBoxAlone() {
        #expect(GatewayJob.placing("", prefix: "Note:", now: "Note: urgent", sawPartial: false) == nil)
    }

    @Test func theStreamGetsSixteenBitLittleEndianSamples() throws {
        let format = try #require(
            AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false))
        let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4))
        buffer.frameLength = 4
        let samples = try #require(buffer.floatChannelData?[0])
        // Loud enough to clip is clipped, not wrapped around.
        for (index, value) in [Float(0), 0.5, -1, 2].enumerated() { samples[index] = value }
        let pcm = [UInt8](GatewayRecording.pcm16(buffer))
        #expect(pcm == [0x00, 0x00, 0xFF, 0x3F, 0x01, 0x80, 0xFF, 0x7F])
    }
}

/// Send pressed while gateway dictation's words are still to come.
@MainActor
struct SendWhileDictatingTests {
    /// Gateway dictation with a recording that holds nothing, which the job turns into no words
    /// without asking the gateway (the demo never connects anyway).
    private func dictating(_ state: Dictation.State) -> Dictation {
        let dictation = Dictation()
        dictation.throughGateway = true
        dictation.state = state
        dictation.gateway = GatewayJob(
            transcriber: AppModel.demo().transcriber, profile: nil, prefix: "",
            current: { "" }, update: { _ in })
        return dictation
    }

    @Test func sendWaitsForTheWordsAndGoesOnce() {
        let dictation = dictating(.transcribing)
        var sent = 0
        // Pressed twice while the words are on their way.
        dictation.sendWhenTranscribed { sent += 1 }
        dictation.sendWhenTranscribed { sent += 1 }
        #expect(sent == 0)
        dictation.transcribed(heard: true)
        #expect(sent == 1)
        dictation.transcribed(heard: true)
        #expect(sent == 1)
    }

    @Test func sendWhileListeningStopsTheRecordingAndSendsNothingWhenNothingWasSaid() async {
        let dictation = dictating(.listening)
        var sent = 0
        dictation.sendWhenTranscribed { sent += 1 }
        #expect(dictation.state == .transcribing)
        let job = dictation.gateway
        await job?.work?.value
        #expect(dictation.state == .idle)
        #expect(sent == 0)
    }

    @Test func cancellingTheRecordingSendsNothing() {
        let dictation = dictating(.transcribing)
        var sent = 0
        dictation.sendWhenTranscribed { sent += 1 }
        dictation.cancel()
        dictation.transcribed(heard: true)
        #expect(sent == 0)
    }

    @Test func withNothingToWaitForSendGoesAtOnce() {
        // Still asking for the microphone: no recording has started.
        let starting = Dictation()
        starting.throughGateway = true
        starting.state = .starting
        var sent = 0
        starting.sendWhenTranscribed { sent += 1 }
        #expect(sent == 1)
        #expect(starting.state == .idle)
        // On-device words are already in the box.
        Dictation().sendWhenTranscribed { sent += 1 }
        #expect(sent == 2)
    }
}
