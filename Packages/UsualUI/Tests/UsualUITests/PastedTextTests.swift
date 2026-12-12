import Foundation
import HermesKit
import Testing

@testable import UsualUI

@MainActor struct PastedTextTests {
    @Test func longMeansOver3000CharactersOrOver40Lines() {
        #expect(!PastedText.isLong(String(repeating: "a", count: 3_000)))
        #expect(PastedText.isLong(String(repeating: "a", count: 3_001)))
        #expect(!PastedText.isLong(Array(repeating: "x", count: 40).joined(separator: "\n")))
        #expect(PastedText.isLong(Array(repeating: "x", count: 41).joined(separator: "\n")))
    }

    @Test func anInsertionIsWhatGrewAndWhere() {
        #expect(PastedText.insertion(from: "ab", to: "aXYb") == PastedText.Insertion(text: "XY", offset: 1))
        #expect(PastedText.insertion(from: "", to: "new") == PastedText.Insertion(text: "new", offset: 0))
        // A paste over a selection: what replaced it.
        #expect(PastedText.insertion(from: "a--b", to: "aLONGb") == PastedText.Insertion(text: "LONG", offset: 1))
        #expect(PastedText.insertion(from: "abc", to: "ab") == nil)
    }

    @Test func pastesAreNamedAsHermessDesktopNamesThem() {
        let paste = PastedText.attachment("hello", at: Date(timeIntervalSince1970: 0))
        #expect(PastedText.isPasted(paste.name))
        #expect(paste.kind == .file)
        #expect(PastedText.isPasted("/home/hermes/attachments/pasted_content_20261207-221804_4f2a-2.txt"))
        #expect(!PastedText.isPasted("notes.txt"))
        #expect(PastedText.summary(of: Data("\n  First line  \nsecond".utf8)).firstLine == "First line")
    }

    @Test func pastesThatCantGoAsFilesGoAsTextAfterYourWords() {
        let pastes = [PastedText.attachment("log one"), PastedText.attachment("log two")]
        #expect(PastedText.inline("Why?", pastes) == "Why?\n\nlog one\n\nlog two")
        #expect(PastedText.inline("  ", pastes) == "log one\n\nlog two")
    }

    @Test func aLongPasteBecomesAFileAndCommandZPutsItBack() throws {
        let paste = LongPaste()
        paste.begin("chat")
        let long = Array(repeating: "log line", count: 50).joined(separator: "\n")
        #expect(paste.changed(from: "Hi", to: "Hi", owner: "chat", typing: true) == nil)
        let pasted = try #require(paste.changed(from: "Hi ", to: "Hi " + long, owner: "chat", typing: true))
        #expect(String(decoding: pasted.attachment.data, as: UTF8.self) == long)
        #expect(pasted.restore == "Hi ")
        #expect(pasted.cursor == 3)
        // The box going back isn't a change of its own.
        #expect(paste.changed(from: "Hi " + long, to: "Hi ", owner: "chat", typing: true) == nil)
        let undo = try #require(paste.takeUndo(text: "Hi ", attachments: [pasted.attachment]))
        #expect(undo.after == "Hi " + long)
        // Putting it back isn't a paste either.
        #expect(paste.changed(from: "Hi ", to: undo.after, owner: "chat", typing: true) == nil)
    }

    @Test func typingAfterThePasteEndsCommandZ() throws {
        let paste = LongPaste()
        paste.begin("chat")
        let long = String(repeating: "a", count: 4_000)
        let pasted = try #require(paste.changed(from: "", to: long, owner: "chat", typing: true))
        _ = paste.changed(from: long, to: "", owner: "chat", typing: true)
        _ = paste.changed(from: "", to: "x", owner: "chat", typing: true)
        #expect(paste.takeUndo(text: "x", attachments: [pasted.attachment]) == nil)
    }

    @Test func textTheAppPutsInIsNotAPaste() {
        let paste = LongPaste()
        paste.begin("chat")
        let long = String(repeating: "a", count: 4_000)
        // A draft arriving with another conversation, a prefill, or the field without focus.
        #expect(paste.changed(from: "", to: long, owner: "other chat", typing: true) == nil)
        paste.expect(long + "b")
        #expect(paste.changed(from: "", to: long + "b", owner: "other chat", typing: true) == nil)
        #expect(paste.changed(from: "", to: long, owner: "other chat", typing: false) == nil)
    }

    @Test func aScansTextNamesItsPages() {
        #expect(ScannedDocument.textFile(["", " "]).isEmpty)
        #expect(ScannedDocument.textFile(["Receipt"]) == "Receipt\n")
        #expect(ScannedDocument.textFile(["One", ""]) == "Page 1\n\nOne\n\nPage 2\n\n(no text found)\n")
    }
}
