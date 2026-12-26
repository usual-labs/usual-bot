import CoreGraphics
import SwiftUI
import Testing

@testable import UsualUI

#if os(macOS)
    import AppKit
#endif

/// The iPhone's dictation bar: its rules, and its row against the idle box's.
@MainActor struct DictationBarTests {
    private typealias Role = ComposerLayout.Role

    @Test func theFillSaysWhatsHappening() {
        // "Preparing…" goes where the hint does (`words`); the row has the quiet bars.
        #expect(DictationBar.fill(.starting, sending: false) == .bars)
        #expect(DictationBar.fill(.listening, sending: false) == .bars)
        #expect(DictationBar.fill(.transcribing, sending: false) == .transcribing)
        #expect(DictationBar.fill(.listening, sending: true) == .sending)
        #expect(DictationBar.fill(.transcribing, sending: true) == .sending)
        // Stop's words are in: the bar stays on "Transcribing…" until the keys take it to typing,
        // and never goes back to the waveform and Stop.
        #expect(DictationBar.fill(.transcribing, sending: false, wordsIn: true) == .transcribing)
    }

    @Test func theWordsRowShowsWordsOrTheHint() {
        #expect(DictationBar.words("", state: .starting, live: false) == .preparing)
        #expect(DictationBar.words("", state: .starting, live: nil) == .preparing)
        #expect(DictationBar.words("", state: .listening, live: nil) == .none)
        #expect(DictationBar.words("", state: .listening, live: true) == .none)
        #expect(DictationBar.words("", state: .listening, live: false) == .hint)
        // After Stop, and while Try Again runs, the field's empty line, with "Transcribing…" in the
        // row, whether or not the gateway streamed.
        #expect(DictationBar.words("", state: .transcribing, live: false) == .none)
        #expect(DictationBar.words("", state: .transcribing, live: nil) == .none)
        #expect(DictationBar.words("Note:", state: .transcribing, live: nil) == .words)
        #expect(DictationBar.words("Note:", state: .starting, live: nil) == .words)
        #expect(DictationBar.words("Check", state: .listening, live: false) == .words)
    }

    @Test func theStopHintIsOfferedOnTheFirstThreeTapTakes() {
        for seen in 0..<3 {
            #expect(
                DictationBar.words(
                    "", state: .listening, live: true, talking: false, slidAway: false, takesSeen: seen, bar: true)
                    == .stopHint)
        }
        #expect(
            DictationBar.words(
                "", state: .listening, live: true, talking: false, slidAway: false, takesSeen: 3, bar: true)
                == .none)
        #expect(DictationBar.offersStopHint(seen: 0))
        #expect(DictationBar.offersStopHint(seen: 2))
        #expect(!DictationBar.offersStopHint(seen: 3))
    }

    @Test func theStopHintIsNeverOnAHoldAGatewayThatCantStreamOrTheMac() {
        #expect(
            DictationBar.words(
                "", state: .listening, live: true, talking: true, slidAway: false, takesSeen: 0, bar: true)
                == .hold(.send))
        #expect(
            DictationBar.words(
                "", state: .listening, live: false, talking: false, slidAway: false, takesSeen: 0, bar: true)
                == .hint)
        #expect(
            DictationBar.words(
                "", state: .listening, live: true, talking: false, slidAway: false, takesSeen: 0, bar: false)
                == .none)
        #expect(
            DictationBar.words(
                "Can you", state: .listening, live: true, talking: false, slidAway: false, takesSeen: 0, bar: true)
                == .words)
        #expect(
            DictationBar.words(
                "", state: .starting, live: true, talking: false, slidAway: false, takesSeen: 0, bar: true)
                == .preparing)
    }

    @Test func outsideATakeTheRowsKeyIsTheTakesAlone() {
        let row = { (active: Bool, says: Bool, running: Bool) in
            DictationBar.Row(
                active: active, sending: nil, transcribing: false, says: says, running: running)
        }
        // Typing the first letter and a reply starting animate as they always have.
        #expect(row(false, false, false) == row(false, true, false))
        #expect(row(false, false, false) == row(false, false, true))
        // In a take, the words coming and a reply starting change its row at once.
        #expect(row(true, false, false) != row(true, true, false))
        #expect(row(true, false, false) != row(true, false, true))
    }

    @Test func stopIsOffOnceSendIsPressed() {
        // The button's own `.disabled` reads it, in the bar only.
        let dictation = Dictation()
        let stop = { (sending: Bool, bar: Bool) in
            MicButton(dictation: dictation, sending: sending, bar: bar, start: {}).stopsOff
        }
        #expect(stop(true, true))
        #expect(!stop(false, true))
        #expect(!stop(true, false))
    }

    private func start(_ tapped: Bool, keysUp: Bool, focused: Bool, hardware: Bool = false) -> DictationBar.Start {
        DictationBar.start(tapped: tapped, keyboardUp: keysUp, focused: focused, hardwareKeys: hardware)
    }

    @Test func aTapWithTheKeysUpStartsAsTheyGoDown() {
        #expect(start(true, keysUp: true, focused: true) == .withKeysDown)
        // Push-to-talk leaves the keys where they are.
        #expect(start(false, keysUp: true, focused: true) == .now)
        // No keys and no focus: nothing to move.
        #expect(start(true, keysUp: false, focused: false) == .now)
        #expect(start(false, keysUp: false, focused: false) == .now)
    }

    /// A hardware keyboard raises no keys but types into the field: the take takes its focus, so
    /// nothing typed goes into the field, tapped or held, and gives it back as it ends.
    @Test func aHardwareKeyboardsFocusIsTakenForTheTake() {
        #expect(start(true, keysUp: false, focused: true, hardware: true) == .nowUnfocused)
        #expect(start(false, keysUp: false, focused: true, hardware: true) == .nowUnfocused)
    }

    /// Focus with the keys still on their way up isn't a hardware keyboard's: they go down for the
    /// take, and nothing brings them up again after ✕ or Send.
    @Test func keysStillRisingGoDownForTheTake() {
        #expect(start(true, keysUp: false, focused: true) == .withKeysDown)
        #expect(start(false, keysUp: false, focused: true) == .now)
    }

    /// A take waiting on the keys, or to give focus back, does so only in the chat it started in,
    /// and once: the next chat's box neither starts it nor takes the focus for it.
    @Test func whatATakeStillHasToDoStaysWithItsChat() {
        var pending = DictationBar.Pending(keysDownIn: "forge", refocusesIn: "forge")
        let elsewhere = [pending.startsOnKeysDown(in: "atlas"), pending.refocuses(in: "atlas")]
        let after = [pending.startsOnKeysDown(in: "forge"), pending.refocuses(in: "forge")]
        #expect(elsewhere == [false, false])
        #expect(after == [false, false])
        pending = DictationBar.Pending(keysDownIn: "forge", refocusesIn: "forge")
        let here = [pending.startsOnKeysDown(in: "forge"), pending.refocuses(in: "forge")]
        #expect(here == [true, true])
        #expect(pending == DictationBar.Pending())
    }

    /// The keys going down start the take a turn later. Seeing it waiting doesn't use it up: a
    /// chat switch in that turn clears it, as the box does, and then nothing starts.
    @Test func aChatSwitchBeforeTheTurnStartsNothing() {
        var pending = DictationBar.Pending(keysDownIn: "forge")
        let waits = [pending.waitsForKeys(in: "atlas"), pending.waitsForKeys(in: "forge")]
        #expect(waits == [false, true])
        #expect(pending.keysDownIn == "forge")
        // No switch: it starts, once.
        var stays = pending
        let starts = stays.startsOnKeysDown(in: "forge")
        #expect(starts)
        #expect(stays == DictationBar.Pending())
        // The switch, as `MessageBox.onChange(of: conversation)` makes it.
        pending = DictationBar.Pending()
        let startsAfter = pending.startsOnKeysDown(in: "forge")
        #expect(!startsAfter)
        #expect(pending == DictationBar.Pending())
    }

    @Test func theBarsAreShorterThanTheButtons() {
        #expect(DictationBar.barsHeight(button: 34) == 26)
        #expect(DictationBar.lines == 3)
    }

    #if os(macOS)
        /// The bar's waveform, as drawn: 26 pt in a 34 pt row.
        @Test func theBarsDrawnAreTheRulesHeight() {
            let dictation = Dictation()
            dictation.state = .listening
            let height = NSHostingView(
                rootView: DictationFill(dictation: dictation)
                    .environment(\.composerButtonSize, 34)
                    .frame(width: 200)
            ).fittingSize.height
            #expect(height == 26)
        }
    #endif

    // MARK: The row

    /// The iPhone box's inside at the default size: 378 pt less 6 pt of inset each side.
    private static let width: CGFloat = 366

    /// `+` or ✕, the text 21.5 pt a line, and the trailing group: the mic 6 pt from the call
    /// button or Send, and Queue 6 pt from Send, where there's one. The bar's Stop is drawn
    /// `stopShift` left of the mic's place, and its bars end as far before their frame's end.
    private func frames(
        bar: Bool, expanded: Bool? = nil, button: CGFloat = 34, queue: Bool = false, width: CGFloat = Self.width
    ) -> (frames: [Role: CGRect], height: CGFloat) {
        let gaps: CGFloat = 6 + (queue ? 6 : 0)
        let trailing = CGSize(width: button * (queue ? 3 : 2) + gaps, height: button)
        let parts: [(Role, CGSize)] =
            [(.leading, CGSize(width: button, height: button))] + (bar ? [(.fill, CGSize(width: 10, height: 26))] : [])
            + [(.text, CGSize(width: 200, height: 33.5)), (.trailing, trailing)]
        let layout = ComposerLayout(
            expanded: expanded ?? bar, fillSpacing: bar ? DictationBar.fillSpacing : nil
        ).frames(width: width, roles: parts.map(\.0), ideal: parts.map(\.1)) { role, proposed in
            switch role {
            case .text: CGSize(width: proposed, height: 33.5)
            case .fill: CGSize(width: proposed, height: 26)
            default: .zero
            }
        }
        return (Dictionary(uniqueKeysWithValues: zip(parts.map(\.0), layout.frames)), layout.size.height)
    }

    /// From the tap, the bar keeps the text's one line over the row, as the box had it: the keys
    /// going down and the first words coming change nothing of its height.
    @Test func aTakeKeepsTheBoxsHeight() {
        let typing = frames(bar: false, expanded: true).height
        #expect(frames(bar: true).height == typing)
        #expect(typing == 33.5 + 4 + 34)
    }

    /// ✕ where `+` was and Send where the call button was, on the same bottom line; Stop 12 pt
    /// from Send, as in the mockup, 6 pt left of the mic's place.
    @Test func theRowsButtonsAreTheMockups() {
        let idle = frames(bar: false).frames
        let (bar, height) = frames(bar: true)
        #expect(bar[.leading]?.minX == idle[.leading]?.minX)
        #expect(bar[.trailing]?.maxX == idle[.trailing]?.maxX)
        #expect(bar[.leading]?.maxY == height)
        #expect(bar[.trailing]?.maxY == height)
        // In the box: ✕ at 6, Stop at 292 (the mic at 298), Send at 338. The group is as wide.
        #expect(idle[.trailing]?.minX == CGFloat(298 - 6))
        #expect(bar[.trailing]?.width == idle[.trailing]?.width)
        #expect(frames(bar: true).frames[.trailing].map { $0.minX - DictationBar.stopShift } == CGFloat(292 - 6))
        // With Queue: Stop at 252, Queue at 298, Send at 338.
        #expect(
            frames(bar: true, queue: true).frames[.trailing].map { $0.minX - DictationBar.stopShift }
                == CGFloat(252 - 6))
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
        // In the box: from 52 to 280, or to 240 with Queue, where they're drawn.
        let drawnEnd = { (queue: Bool) in
            frames(bar: true, queue: queue).frames[.fill].map { $0.maxX - DictationBar.stopShift }
        }
        #expect(frames(bar: true).frames[.fill]?.minX == CGFloat(52 - 6))
        #expect(drawnEnd(false) == CGFloat(280 - 6))
        #expect(drawnEnd(true) == CGFloat(240 - 6))
    }

    /// At the largest text (50 pt buttons), with Queue, down to the narrowest phone's box (an
    /// iPhone SE's 339 pt inside) and past it to where the bars are gone: the bars give up their
    /// room, the buttons keep theirs and never overlap, and the row is never wider than it's given.
    @Test func theBarsShrinkFirst() {
        // ✕ 50, 12, bars, 12, then Stop 50, 6, Queue 50, 6, Send 50, with Stop drawn 6 pt left.
        let noBars: CGFloat = 50 + 12 + 12 + 50 + 6 + 50 + 6 + 50
        for width in [Self.width, 339, 300, noBars] {
            let bar = frames(bar: true, button: 50, queue: true, width: width).frames
            let leading = bar[.leading] ?? .null
            let trailing = bar[.trailing] ?? .null
            let fill = bar[.fill] ?? .null
            #expect(leading.minX == 0)
            #expect(leading.width == 50)
            #expect(trailing.maxX == width)
            #expect(trailing.width == CGFloat(50 * 3 + 6 + 6))
            #expect(fill.minX - leading.maxX == 12)
            #expect(trailing.minX - fill.maxX == 12)
            #expect(fill.width == width - noBars)
            #expect(bar.values.allSatisfy { $0.maxX <= width + 0.001 })
        }
    }
}
