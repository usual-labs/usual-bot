import Foundation
import Testing

@testable import HelperCore

@Suite struct SpeechTests {
    private let voices = [
        SpeechVoice(id: "samantha", name: "Samantha", lang: "en-US", quality: 1),
        SpeechVoice(id: "daniel", name: "Daniel", lang: "en-GB", quality: 1),
        SpeechVoice(id: "zoe", name: "Zoe", lang: "en-US", quality: 3),
        SpeechVoice(id: "ava", name: "Ava", lang: "en-US", quality: 2),
        SpeechVoice(id: "alva", name: "Alva", lang: "sv-SE", quality: 2),
    ]

    @Test func voicesComeBestFirstThenByName() {
        #expect(SpeechVoice.ordered(voices).map(\.id) == ["zoe", "alva", "ava", "daniel", "samantha"])
    }

    @Test func theChosenVoiceSpeaksOnlyItsOwnLanguage() {
        #expect(SpeechVoice.pick("daniel", for: "en-US", from: voices)?.id == "daniel")
        #expect(SpeechVoice.pick("daniel", for: "sv-SE", from: voices)?.id == "alva")
        #expect(SpeechVoice.pick(nil, for: "en-AU", from: voices)?.id == "zoe")
        #expect(SpeechVoice.pick(nil, for: "fi-FI", from: voices) == nil)
    }

    @Test func bestAvailableIsNeverAJokeVoice() {
        let plain = [
            SpeechVoice(id: "com.apple.speech.synthesis.voice.Albert", name: "Albert", lang: "en-US", quality: 1),
            SpeechVoice(id: "com.apple.eloquence.en-US.Eddy", name: "Eddy", lang: "en-US", quality: 1),
            SpeechVoice(id: "com.apple.voice.compact.en-GB.Daniel", name: "Daniel", lang: "en-GB", quality: 1),
            SpeechVoice(id: "com.apple.voice.compact.en-US.Samantha", name: "Samantha", lang: "en-US", quality: 1),
        ]
        #expect(SpeechVoice.pick(nil, for: "en-US", from: plain)?.name == "Samantha")
        #expect(SpeechVoice.pick(nil, for: "en-GB", from: plain)?.name == "Daniel")
        #expect(SpeechVoice.ordered(plain).map(\.name) == ["Daniel", "Samantha", "Albert", "Eddy"])
        #expect(SpeechVoice.pick(plain[0].id, for: "en-US", from: plain)?.name == "Albert")
    }

    @Test func soundKeepsItsSamples() {
        let samples: [Float] = [0, 0.5, -0.5, 1, -1, 2]
        let back = PCM16.floats(PCM16.data(samples))
        #expect(back.count == 6)
        for (heard, said) in zip(back, [0, 0.5, -0.5, 1, -1, 1] as [Float]) { #expect(abs(heard - said) < 0.001) }
        #expect(PCM16.data([Int16(-2), 258]) == Data([0xFE, 0xFF, 0x02, 0x01]))
        // Half a sample at the end has no partner.
        #expect(PCM16.floats(Data([0, 0, 1])).count == 1)
    }

    @Test func aSpeechLineCarriesSoundAsBase64() {
        let request = Request.parse(#"{"do":"sound","token":7,"pcm":"/v8CAQ=="}"#)
        #expect(request?.token == 7)
        #expect(request?.pcm == Data([0xFE, 0xFF, 0x02, 0x01]))
        var said = Reply(event: "said")
        said.token = 7
        said.pcm = Data([0xFE, 0xFF])
        #expect(said.line.contains(#""pcm":"\/v8=""#))
        #expect(!said.line.contains("\n"))
    }
}
