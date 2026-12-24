import CoreGraphics
import Foundation
import SwiftUI
import Testing

@testable import UsualUI

struct TooltipTests {
    /// A 1000 × 800 window at the screen's origin; AppKit's y grows upward.
    private let window = CGRect(x: 0, y: 0, width: 1000, height: 800)
    private let size = CGSize(width: 80, height: 22)

    @Test func goesCentredAboveTheControl() {
        let button = CGRect(x: 400, y: 100, width: 30, height: 30)
        let frame = TooltipPlacement.frame(size: size, anchor: button, within: window)
        #expect(frame.midX == button.midX)
        #expect(frame.minY == button.maxY + TooltipPlacement.gap)
    }

    /// The call tray's buttons, as a 1100 pt window has them: each tooltip above the box,
    /// centred on its own button, or kept inside the window at its edge; never over another tray
    /// control or the time.
    @Test func theTraysTooltipsEachSitOverTheirOwnButton() {
        let box = CGRect(x: 300, y: 17, width: 774, height: 89)
        let pill = CGRect(x: 851, y: 59, width: 107, height: 28)
        let buttons = [966, 1002, 1038].map { CGRect(x: CGFloat($0), y: 59, width: 28, height: 28) }
        let words = [CGSize(width: 96, height: 24), CGSize(width: 52, height: 24), CGSize(width: 112, height: 24)]
        let wide = CGRect(x: 0, y: 0, width: 1100, height: 950)
        for (button, size) in zip(buttons, words) {
            let frame = TooltipPlacement.frame(
                size: size, anchor: button, clearing: [.init(frame: box, always: true)], within: wide)
            #expect(frame.midX == button.midX || frame.maxX == wide.maxX - TooltipPlacement.margin)
            #expect(frame.minX <= button.midX && button.midX <= frame.maxX)
            #expect(frame.minY >= box.maxY)
            #expect(!frame.intersects(pill) && buttons.allSatisfy { !frame.intersects($0) })
            #expect(wide.insetBy(dx: TooltipPlacement.margin, dy: 0).contains(frame))
        }
    }

    @Test func goesBelowWithNoRoomAbove() {
        let button = CGRect(x: 400, y: 770, width: 30, height: 26)
        let frame = TooltipPlacement.frame(size: size, anchor: button, within: window)
        #expect(frame.maxY == button.minY - TooltipPlacement.gap)
    }

    @Test func staysInsideTheWindowAtItsSides() {
        let left = TooltipPlacement.frame(
            size: size, anchor: CGRect(x: 2, y: 100, width: 20, height: 20), within: window)
        #expect(left.minX == window.minX + TooltipPlacement.margin)
        let right = TooltipPlacement.frame(
            size: size, anchor: CGRect(x: 985, y: 100, width: 15, height: 20), within: window)
        #expect(right.maxX == window.maxX - TooltipPlacement.margin)
    }

    @Test func clearsTheMessageBoxTop() {
        let box = CGRect(x: 200, y: 20, width: 600, height: 120)
        let send = CGRect(x: 760, y: 30, width: 30, height: 30)
        let frame = TooltipPlacement.frame(
            size: size, anchor: send, clearing: [.init(frame: box, always: true)], within: window)
        #expect(frame.minY == box.maxY + TooltipPlacement.gap)
        #expect(frame.midX == send.midX)
    }

    @Test func belowIsUnderTheControlNotTheBox() {
        // A box at the very top of a short window: no room over it, so the tooltip goes under the
        // control itself.
        let short = CGRect(x: 0, y: 0, width: 1000, height: 200)
        let box = CGRect(x: 200, y: 40, width: 600, height: 150)
        let send = CGRect(x: 760, y: 50, width: 30, height: 30)
        let frame = TooltipPlacement.frame(
            size: size, anchor: send, clearing: [.init(frame: box, always: true)], within: short)
        #expect(frame.maxY == send.minY - TooltipPlacement.gap)
    }

    @Test func fitsAWindowTooShortForEitherSide() {
        let tiny = CGRect(x: 0, y: 0, width: 300, height: 40)
        let frame = TooltipPlacement.frame(
            size: size, anchor: CGRect(x: 100, y: 5, width: 30, height: 30), within: tiny)
        #expect(frame.minY >= tiny.minY + TooltipPlacement.margin)
        #expect(frame.maxY <= tiny.maxY - TooltipPlacement.margin)
    }

    /// The window's room for the shadow stops at the control: a tooltip's window over a control
    /// whose pointing hand reached that far left the arrow on it, and on the next control after it
    /// (seen on the footer's round button, December 2026).
    @Test func itsWindowLeavesTheControlUncovered() {
        let inset: CGFloat = 12
        let short = CGRect(x: 0, y: 0, width: 1000, height: 40)
        for (anchor, bounds) in [
            (CGRect(x: 500, y: 400, width: 36, height: 36), window),  // above
            (CGRect(x: 500, y: 760, width: 36, height: 36), window),  // below
            (CGRect(x: 500, y: 5, width: 30, height: 30), short),  // before
            (CGRect(x: 10, y: 5, width: 30, height: 30), short),  // after
        ] {
            let label = TooltipPlacement.frame(size: size, anchor: anchor, within: bounds)
            let frame = TooltipPlacement.window(label: label, inset: inset, anchor: anchor)
            #expect(!frame.intersects(anchor), "\(anchor)")
            #expect(frame.contains(label.insetBy(dx: -TooltipPlacement.gap, dy: -TooltipPlacement.gap)), "\(anchor)")
        }
        // Clear of the control, it keeps all its room.
        let far = CGRect(x: 100, y: 100, width: 80, height: 22)
        let corner = CGRect(x: 0, y: 0, width: 30, height: 30)
        let kept = TooltipPlacement.window(label: far, inset: inset, anchor: corner)
        #expect(kept == far.insetBy(dx: -inset, dy: -inset))
    }

    @Test func neverCoversItsOwnControlWithNoRoomAboveOrBelow() {
        let short = CGRect(x: 0, y: 0, width: 1000, height: 40)
        let button = CGRect(x: 500, y: 5, width: 30, height: 30)
        let frame = TooltipPlacement.frame(size: size, anchor: button, within: short)
        #expect(!frame.intersects(button))
        #expect(frame.maxX == button.minX - TooltipPlacement.gap)
        // At the window's left edge it goes on the right instead.
        let left = CGRect(x: 10, y: 5, width: 30, height: 30)
        let after = TooltipPlacement.frame(size: size, anchor: left, within: short)
        #expect(after.minX == left.maxX + TooltipPlacement.gap)
    }

    @Test func clearsTheBarOverTheMessageBox() {
        // A bar's Stop sits right over the mic; the clearance is the box and its bars together.
        let box = CGRect(x: 200, y: 20, width: 600, height: 60)
        let stop = CGRect(x: 740, y: box.maxY + 6, width: 50, height: 26)
        let group = box.union(stop.insetBy(dx: 0, dy: -4))
        let mic = CGRect(x: 730, y: 30, width: 30, height: 30)
        let frame = TooltipPlacement.frame(
            size: size, anchor: mic, clearing: [.init(frame: box, always: true), .init(frame: group)], within: window)
        #expect(!frame.intersects(stop))
        #expect(!frame.intersects(mic))
        #expect(frame.minY == group.maxY + TooltipPlacement.gap)
    }

    /// The box with a goal bar, then a queue of three messages over it, as December 2026's showed.
    private let box = CGRect(x: 200, y: 20, width: 600, height: 60)
    private func queueRow(_ index: Int) -> CGRect {
        // The card's rows are 30 pt apart, the first 34 pt under the card's top at 230.
        CGRect(x: 740, y: 230 - 34 - 26 - CGFloat(index) * 30, width: 26, height: 26)
    }
    private var bars: CGRect { CGRect(x: 200, y: 20, width: 600, height: 250) }

    @Test func aQueuedMessagesButtonsTipSitsByIt() {
        // Lower rows are further from the bars' top than `reach`: the tooltip goes right over the
        // button, over the row above, not up over the chat.
        for index in 1...2 {
            let button = queueRow(index)
            let frame = TooltipPlacement.frame(
                size: size, anchor: button, clearing: [.init(frame: bars)], within: window)
            #expect(frame.minY == button.maxY + TooltipPlacement.gap)
            #expect(frame.midX == button.midX)
        }
    }

    @Test func aTipWithinReachStillClearsTheBars() {
        // Its top 34 pt under the bars' top: the tooltip goes over them, as before.
        let button = CGRect(x: 740, y: bars.maxY - 34 - 26, width: 26, height: 26)
        let frame = TooltipPlacement.frame(size: size, anchor: button, clearing: [.init(frame: bars)], within: window)
        #expect(frame.minY == bars.maxY + TooltipPlacement.gap)
    }

    @Test func reachGrowsWithTheZoom() {
        // 50 pt under the bars' top: too far at 100%, within reach at 150%.
        let button = CGRect(x: 740, y: bars.maxY - 50 - 26, width: 26, height: 26)
        let actual = TooltipPlacement.frame(size: size, anchor: button, clearing: [.init(frame: bars)], within: window)
        #expect(actual.minY == button.maxY + TooltipPlacement.gap)
        let zoomed = TooltipPlacement.frame(
            size: size, anchor: button, clearing: [.init(frame: bars)], zoom: 1.5, within: window)
        #expect(zoomed.minY == bars.maxY + TooltipPlacement.gap)
    }

    @Test func theMessageBoxsOwnButtonsClearItHoweverTallItIs() {
        // Ten lines of text over the send button; only a far bar over them is left alone.
        let tall = CGRect(x: 200, y: 20, width: 600, height: 240)
        let send = CGRect(x: 760, y: 30, width: 30, height: 30)
        let group = tall.union(CGRect(x: 200, y: 400, width: 600, height: 40))
        let frame = TooltipPlacement.frame(
            size: size, anchor: send, clearing: [.init(frame: tall, always: true), .init(frame: group)], within: window)
        #expect(frame.minY == tall.maxY + TooltipPlacement.gap)
    }

    @Test func aNameIsCutOnlyWhenItNeedsMoreRoomThanItHas() {
        #expect(CutShort.isCut(shown: 60, whole: 92))
        #expect(!CutShort.isCut(shown: 92, whole: 92))
        // Rounding isn't cutting.
        #expect(!CutShort.isCut(shown: 92, whole: 92.4))
        // Not laid out yet.
        #expect(!CutShort.isCut(shown: 0, whole: 92))
    }

    @Test func aPopoverIsBoundByTheWindowItHangsFrom() {
        let popover = CGRect(x: 300, y: 300, width: 200, height: 120)
        #expect(TooltipPlacement.bounds(window: popover, parent: window, screen: nil) == window)
        // Hanging past the window's edge, the popover still counts.
        let past = CGRect(x: 900, y: 300, width: 200, height: 120)
        #expect(TooltipPlacement.bounds(window: past, parent: window, screen: nil).maxX == 1100)
        // Never off the screen.
        let screen = CGRect(x: 0, y: 0, width: 1050, height: 800)
        #expect(TooltipPlacement.bounds(window: past, parent: window, screen: screen).maxX == 1050)
    }

    @Test func voiceOverHearsOnlyWhatTheTextUsedToSay() {
        #expect(TipShortcut.said("Send", .send(commandReturn: false)) == "Send")
        #expect(TipShortcut.said("Stop", TipShortcut.stop.spoken()) == "Stop (⌘.)")
        #expect(
            TipShortcut.said("Sends when this reply ends", .queue(commandReturn: false))
                == "Sends when this reply ends (⌥Return)")
        #expect(TipShortcut.said("Close", nil) == "Close")
    }

    @Test func sendAndQueueFollowTheSendSetting() {
        #expect(TipShortcut.send(commandReturn: false).keys == "↩")
        #expect(TipShortcut.send(commandReturn: true).keys == "⌘↩")
        #expect(TipShortcut.queue(commandReturn: false).keys == "⌥↩")
        #expect(TipShortcut.queue(commandReturn: true).keys == "⌥⌘↩")
    }

    @Test func shortcutsReadAsTheMenusWriteThem() {
        #expect(TipShortcut.stop.keys == "⌘.")
        #expect(TipShortcut.dictate.keys == "⌘D")
        #expect(TipShortcut.sidebar.keys == "⌃⌘S")
        #expect(TipShortcut.library.keys == "⇧⌘L")
        #expect(TipShortcut.escape.keys == "⎋")
        #expect(TipShortcut(.leftArrow, modifiers: []).keys == "←")
    }

    @Test func waitsUnlessOneJustShowed() {
        let now = Date(timeIntervalSinceReferenceDate: 1000)
        #expect(TooltipTiming.wait(now: now, warmSince: nil) == TooltipTiming.delay)
        #expect(TooltipTiming.wait(now: now, warmSince: now.addingTimeInterval(-0.1)) == 0)
        #expect(
            TooltipTiming.wait(now: now, warmSince: now.addingTimeInterval(-TooltipTiming.warm - 0.1))
                == TooltipTiming.delay)
    }
}
