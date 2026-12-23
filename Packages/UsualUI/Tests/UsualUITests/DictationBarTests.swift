import CoreGraphics
import Testing

@testable import UsualUI

/// The iPhone's dictation bar: its rules, and its row against the idle box's.
@MainActor struct DictationBarTests {
    private typealias Role = ComposerLayout.Role

    @Test func theFillSaysWhatsHappening() {
        #expect(DictationBar.fill(.starting, sending: false) == .preparing)
        #expect(DictationBar.fill(.listening, sending: false) == .bars)
        #expect(DictationBar.fill(.transcribing, sending: false) == .transcribing)
        #expect(DictationBar.fill(.listening, sending: true) == .sending)
        #expect(DictationBar.fill(.transcribing, sending: true) == .sending)
    }

    @Test func theWordsRowShowsWordsOrTheHint() {
        #expect(DictationBar.words("", state: .starting, live: false) == .none)
        #expect(DictationBar.words("", state: .listening, live: nil) == .none)
        #expect(DictationBar.words("", state: .listening, live: true) == .none)
        #expect(DictationBar.words("", state: .listening, live: false) == .hint)
        // After Stop the hint's line stays, for "Transcribing…", so the box doesn't jump.
        #expect(DictationBar.words("", state: .transcribing, live: false) == .hint)
        #expect(DictationBar.words("Note:", state: .starting, live: nil) == .words)
        #expect(DictationBar.words("Check", state: .listening, live: false) == .words)
    }

    @Test func stopIsOffOnceSendIsPressed() {
        #expect(DictationBar.stopEnabled(sending: false))
        #expect(!DictationBar.stopEnabled(sending: true))
    }

    @Test func aTapPutsTheKeysAwayOnlyWhenTheyreUp() {
        #expect(DictationBar.focusOnStart(tapped: true, keyboardUp: true) == false)
        // A hardware keyboard: no keys up, and the cursor stays for Return to send.
        #expect(DictationBar.focusOnStart(tapped: true, keyboardUp: false) == nil)
        // Push-to-talk leaves the keys where they are.
        #expect(DictationBar.focusOnStart(tapped: false, keyboardUp: true) == nil)
        #expect(DictationBar.focusOnStart(tapped: false, keyboardUp: false) == nil)
    }

    @Test func theBarsAreShorterThanTheButtons() {
        #expect(DictationBar.barsHeight(button: 34) == 26)
        #expect(DictationBar.lines == 3)
    }

    // MARK: The row

    /// The iPhone box's inside at the default size: 378 pt less 6 pt of inset each side.
    private static let width: CGFloat = 366

    /// `+` or ✕, the text 21.5 pt a line, and the trailing group (mic and call, or Stop and Send,
    /// with Queue between them where there's one).
    private func frames(
        bar: Bool, collapsed: Bool = true, button: CGFloat = 34, queue: Bool = false, width: CGFloat = Self.width
    ) -> (frames: [Role: CGRect], height: CGFloat) {
        let trailing = CGSize(width: button * (queue ? 3 : 2) + 6 * (queue ? 2 : 1), height: button)
        let parts: [(Role, CGSize)] =
            [(.leading, CGSize(width: button, height: button))] + (bar ? [(.fill, CGSize(width: 10, height: 26))] : [])
            + [(.text, CGSize(width: 200, height: 33.5)), (.trailing, trailing)]
        let layout = ComposerLayout(
            expanded: bar, collapsesText: collapsed, fillSpacing: bar ? DictationBar.fillSpacing : nil
        ).frames(width: width, roles: parts.map(\.0), ideal: parts.map(\.1)) { role, proposed in
            switch role {
            case .text: CGSize(width: proposed, height: 33.5)
            case .fill: CGSize(width: proposed, height: 26)
            default: .zero
            }
        }
        return (Dictionary(uniqueKeysWithValues: zip(parts.map(\.0), layout.frames)), layout.size.height)
    }

    @Test func noWordsYetIsTheRowAlone() {
        #expect(frames(bar: true).height == 34)
        // A line of words over the row: 4 pt between them.
        #expect(frames(bar: true, collapsed: false).height == 33.5 + 4 + 34)
    }

    /// ✕ where `+` was, Stop where the mic was, Send where the call button was, on the same
    /// bottom line: no button moves, so push-to-talk's finger stays on the mic.
    @Test func noButtonMoves() {
        let idle = frames(bar: false).frames
        for collapsed in [true, false] {
            let (bar, height) = frames(bar: true, collapsed: collapsed)
            #expect(bar[.leading]?.minX == idle[.leading]?.minX)
            #expect(bar[.trailing]?.minX == idle[.trailing]?.minX)
            #expect(bar[.leading]?.maxY == height)
            #expect(bar[.trailing]?.maxY == height)
        }
        // In the box: ✕ at 6, the mic's place (Stop) at 298, Send at 338.
        #expect(idle[.trailing]?.minX == CGFloat(298 - 6))
    }

    @Test func theBarsKeep12PointsEitherSide() {
        for queue in [false, true] {
            let bar = frames(bar: true, queue: queue).frames
            let fill = bar[.fill] ?? .null
            #expect(fill.minX - (bar[.leading]?.maxX ?? 0) == 12)
            #expect((bar[.trailing]?.minX ?? 0) - fill.maxX == 12)
            // Centred on the row.
            #expect(fill.midY == bar[.trailing]?.midY)
        }
        // In the box: from 52 to 286, or to 246 with Queue.
        #expect(frames(bar: true).frames[.fill]?.minX == CGFloat(52 - 6))
        #expect(frames(bar: true).frames[.fill]?.maxX == CGFloat(286 - 6))
        #expect(frames(bar: true, queue: true).frames[.fill]?.maxX == CGFloat(246 - 6))
    }

    /// At the largest text, with Queue, the bars give up their room before anything moves, and
    /// the row never asks for more than it's given.
    @Test func theBarsShrinkFirst() {
        for width in [Self.width, 300, 220, 120] {
            let bar = frames(bar: true, button: 50, queue: true, width: width).frames
            #expect(bar[.leading]?.minX == 0)
            #expect(bar[.trailing]?.maxX == width)
            #expect((bar[.fill]?.width ?? -1) >= 0)
            #expect(bar.values.allSatisfy { $0.maxX <= width + 0.001 })
        }
        #expect(frames(bar: true, button: 50, queue: true, width: 220).frames[.fill]?.width == 0)
    }
}
