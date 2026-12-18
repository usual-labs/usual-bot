import CoreGraphics
import Testing

@testable import UsualUI

/// The message box's one row: where its text sits beside `+` and the buttons.
struct ComposerLayoutTests {
    private typealias Role = ComposerLayout.Role

    /// A 28 pt `+`, the text at `textHeight`, and 28 pt buttons, on the Mac at actual size.
    private func row(textHeight: CGFloat, leading: Bool = true) -> [Role: CGRect] {
        let parts: [(Role, CGSize)] =
            (leading ? [(.leading, CGSize(width: 28, height: 28))] : [])
            + [(.text, CGSize(width: 200, height: textHeight)), (.trailing, CGSize(width: 64, height: 28))]
        let layout = ComposerLayout(expanded: false).frames(
            width: 400, roles: parts.map(\.0), ideal: parts.map(\.1)
        ) { role, width in
            role == .text ? CGSize(width: width, height: textHeight) : .zero
        }
        return Dictionary(uniqueKeysWithValues: zip(parts.map(\.0), layout.frames))
    }

    @Test func oneLineSitsOnTheButtonsCentre() {
        for leading in [true, false] {
            let frames = row(textHeight: 26, leading: leading)
            #expect(frames[.text]?.minY == 1)
            #expect(frames[.text]?.midY == frames[.trailing]?.midY)
            if leading { #expect(frames[.leading]?.midY == frames[.text]?.midY) }
        }
    }

    /// Half a point off centre rounds down the screen, never past the row's bottom.
    @Test func anOddLineRoundsTowardTheBottom() {
        let frames = row(textHeight: 27)
        #expect(frames[.text]?.minY == 1)
        #expect(frames[.text]?.maxY == 28)
        #expect(row(textHeight: 27.6)[.text]?.maxY == 28)
    }

    @Test func tallTextKeepsTheButtonsOnTheBottomLine() {
        let frames = row(textHeight: 60)
        #expect(frames[.text]?.minY == 0)
        #expect(frames[.leading]?.maxY == 60)
        #expect(frames[.trailing]?.maxY == 60)
    }

    /// iPhone chats: text that wraps beside the buttons gets its own row, keys up or down. The
    /// text is measured at the one row's width: 26 pt a line, wrapping where it runs past the row.
    private func box(words: CGFloat, expandsAbove: CGFloat? = 40) -> [Role: CGRect] {
        let parts: [(Role, CGSize)] = [
            (.leading, CGSize(width: 28, height: 28)), (.text, CGSize(width: words, height: 26)),
            (.trailing, CGSize(width: 64, height: 28)),
        ]
        let layout = ComposerLayout(expanded: false, expandsAbove: expandsAbove, wrappedIndent: 8).frames(
            width: 400, roles: parts.map(\.0), ideal: parts.map(\.1)
        ) { role, width in
            role == .text ? CGSize(width: width, height: 26 * (words / width).rounded(.up)) : .zero
        }
        return Dictionary(uniqueKeysWithValues: zip(parts.map(\.0), layout.frames))
    }

    @Test func wrappedTextGetsItsOwnRow() {
        // 360 pt of words: two lines in the 292 pt row, one line across the box.
        let frames = box(words: 360)
        #expect(frames[.text] == CGRect(x: 8, y: 0, width: 392, height: 26))
        #expect(frames[.leading]?.minY == 30)
        #expect(frames[.trailing]?.minY == 30)
    }

    /// Cut back to a line, or sent, the box goes back to one row by itself.
    @Test func oneLineStaysInTheRow() {
        for words: CGFloat in [0, 200, 292] {
            let frames = box(words: words)
            #expect(frames[.text]?.minX == 36)
            #expect(frames[.trailing]?.minY == 0)
        }
    }

    /// The Mac and rooms don't check: their text wraps in the row.
    @Test func withoutTheCheckTextWrapsInTheRow() {
        let frames = box(words: 360, expandsAbove: nil)
        #expect(frames[.text] == CGRect(x: 36, y: 0, width: 292, height: 52))
        #expect(frames[.trailing]?.maxY == 52)
    }
}
