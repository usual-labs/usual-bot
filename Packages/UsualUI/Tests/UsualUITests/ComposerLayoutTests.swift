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
}
