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
        let frame = TooltipPlacement.frame(size: size, anchor: send, clearing: box, within: window)
        #expect(frame.minY == box.maxY + TooltipPlacement.gap)
        #expect(frame.midX == send.midX)
    }

    @Test func belowIsUnderTheControlNotTheBox() {
        // A box at the very top of a short window: no room over it, so the tooltip goes under the
        // control itself.
        let short = CGRect(x: 0, y: 0, width: 1000, height: 200)
        let box = CGRect(x: 200, y: 40, width: 600, height: 150)
        let send = CGRect(x: 760, y: 50, width: 30, height: 30)
        let frame = TooltipPlacement.frame(size: size, anchor: send, clearing: box, within: short)
        #expect(frame.maxY == send.minY - TooltipPlacement.gap)
    }

    @Test func fitsAWindowTooShortForEitherSide() {
        let tiny = CGRect(x: 0, y: 0, width: 300, height: 40)
        let frame = TooltipPlacement.frame(
            size: size, anchor: CGRect(x: 100, y: 5, width: 30, height: 30), within: tiny)
        #expect(frame.minY >= tiny.minY + TooltipPlacement.margin)
        #expect(frame.maxY <= tiny.maxY - TooltipPlacement.margin)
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
        let frame = TooltipPlacement.frame(size: size, anchor: mic, clearing: group, within: window)
        #expect(!frame.intersects(stop))
        #expect(!frame.intersects(mic))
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
