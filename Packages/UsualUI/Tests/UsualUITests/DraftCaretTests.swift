import Foundation
import Testing

@testable import UsualUI

/// The caret kept when the editor closes is a UTF-16 offset, put back on whatever the draft is then.
struct DraftCaretTests {
    @Test func theSameTextKeepsTheCaret() {
        let text = "hello world"
        #expect(DraftCaret.clamp(8, in: text) == 8)
        let selection = DraftCaret.selection(utf16: 8, in: text)
        #expect(DraftCaret.closeOffset(panelCaret: nil, selection: selection, in: text) == 8)
    }

    @Test func aShorterTextClampsTheCaretToItsEnd() {
        #expect(DraftCaret.clamp(8, in: "hello") == 5)
    }

    @Test func anEmptyTextPutsTheCaretAtTheStart() {
        #expect(DraftCaret.clamp(8, in: "") == 0)
        let selection = DraftCaret.selection(utf16: 8, in: "")
        #expect(DraftCaret.closeOffset(panelCaret: nil, selection: selection, in: "") == 0)
    }

    @Test func aChangeBeforeTheCaretStillClampsInsideTheNewText() {
        // "say hello" with the caret after "hello"; the front was replaced and the draft is shorter.
        #expect(DraftCaret.clamp(9, in: "hi") == 2)
    }

    @Test func anEmojiOrACombinedCharacterLandsOnABoundary() {
        let emoji = "a😀b"
        // "😀" is two UTF-16 units. An offset inside it moves back to its start.
        #expect(DraftCaret.clamp(2, in: emoji) == 1)
        let combined = "e\u{301}"
        #expect(DraftCaret.clamp(1, in: combined) == 0)
        let selection = DraftCaret.selection(utf16: 2, in: emoji)
        #expect(DraftCaret.closeOffset(panelCaret: nil, selection: selection, in: emoji) == 1)
    }

    @Test func aPanelCaretPastTheEndClamps() {
        let caret = NSRange(location: 4, length: 6)
        #expect(DraftCaret.closeOffset(panelCaret: caret, selection: nil, in: "hello") == 5)
    }
}
