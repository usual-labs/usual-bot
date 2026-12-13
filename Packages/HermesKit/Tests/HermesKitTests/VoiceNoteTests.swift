import Foundation
import Testing

@testable import HermesKit

struct VoiceNoteTests {
    @Test func theTranscriptRidesAtTheEndOfTheTextAndComesBackOff() {
        let message = VoiceNote.message("Did I say this right?", transcript: "Ik wil graag\neen koffie.")
        #expect(message == "Did I say this right?\n\nVoice note transcript: \u{201C}Ik wil graag een koffie.\u{201D}")
        let split = VoiceNote.split(message)
        #expect(split.text == "Did I say this right?")
        #expect(split.transcript == "Ik wil graag een koffie.")
    }

    @Test func aNoteWithNoWordsOrNoTranscriptLeavesTheTextAlone() {
        #expect(VoiceNote.message("", transcript: "Hello") == "Voice note transcript: \u{201C}Hello\u{201D}")
        #expect(VoiceNote.message("Hi", transcript: nil) == "Hi")
        #expect(VoiceNote.message("Hi", transcript: "  ") == "Hi")
        #expect(VoiceNote.split("Just text").text == "Just text")
        #expect(VoiceNote.split("Just text").transcript == nil)
    }

    @Test func aSentMessageSplitsIntoTextTranscriptAndTheNote() throws {
        let ref = AttachmentRef(kind: .file, path: "/home/hermes/attachments/Voice note-2.m4a")
        let message = VoiceNote.message("Check this", transcript: "Backups done?") + "\n" + ref.line
        let (text, attachments) = AttachmentRef.split(message)
        #expect(attachments == [ref])
        #expect(VoiceNote.isVoiceNote(try #require(attachments.first).path))
        #expect(VoiceNote.split(text).text == "Check this")
        #expect(VoiceNote.split(text).transcript == "Backups done?")
    }

    @Test func onlyTheAppsVoiceNotesCountAsOnes() {
        #expect(VoiceNote.isVoiceNote("/a/Voice note.m4a"))
        #expect(VoiceNote.isVoiceNote("Voice note-3.M4A"))
        #expect(!VoiceNote.isVoiceNote("/a/interview.m4a"))
        #expect(!VoiceNote.isVoiceNote("/a/Voice note.txt"))
    }

    @MainActor @Test func theDemoHasASentPasteAndAVoiceNoteWithItsTranscript() throws {
        let model = AppModel.demo()
        let texts = { (id: String) -> [String] in
            let thread = model.threads[id]
            return thread?.state.items.compactMap { if case .user(let text) = $0.content { text } else { nil } } ?? []
        }
        #expect(texts("forge").contains { $0.contains(DemoSending.pastePath) })
        let note = try #require(texts("tutor").first { $0.contains("Voice note.m4a") })
        let (text, attachments) = AttachmentRef.split(note)
        #expect(attachments.map(\.path) == [DemoSending.voiceNotePath])
        #expect(VoiceNote.split(text).transcript == DemoSending.voiceNoteWords)
    }
}
