import CoreGraphics
import Foundation
import Testing

@testable import UsualUI

/// `TooltipMachine` with stand-in controls, a clock moved by hand and delays run when the test says.
@MainActor struct TooltipMachineTests {
    final class Control {
        var text: String
        init(_ text: String) { self.text = text }
    }

    @MainActor final class Rig {
        var now = Date(timeIntervalSinceReferenceDate: 0)
        var waiting: [(delay: TimeInterval, action: @MainActor () -> Void, cancelled: Bool)] = []
        var shown: [(text: String, fading: Bool)] = []
        var dismissed = 0
        var monitoring = false
        var pointerOn = true
        /// What the machine hears when it asks, on an exit, whether the pointer is still there.
        var stillOn = false
        var pointer = CGPoint(x: 100, y: 100)
        lazy var machine = TooltipMachine<Control>(
            hooks: .init(
                now: { [unowned self] in now },
                after: { [unowned self] delay, action in
                    let index = waiting.count
                    waiting.append((delay, action, false))
                    return { [unowned self] in waiting[index].cancelled = true }
                },
                canShow: { [unowned self] in pointerOn && !$0.text.isEmpty },
                present: { [unowned self] control, fading in shown.append((control.text, fading)) },
                dismiss: { [unowned self] in dismissed += 1 },
                monitor: { [unowned self] in monitoring = $0 },
                pointerStillOn: { [unowned self] _ in stillOn },
                pointer: { [unowned self] in pointer }))

        /// The rest is over: what's still waiting runs.
        func rest() {
            let due = waiting.filter { !$0.cancelled }
            waiting.removeAll()
            for item in due { item.action() }
        }
    }

    @Test func showsAfterTheRest() {
        let rig = Rig()
        let send = Control("Send")
        rig.machine.entered(send)
        #expect(rig.shown.isEmpty)
        #expect(rig.waiting.first?.delay == TooltipTiming.delay)
        #expect(rig.monitoring)
        rig.rest()
        #expect(rig.shown.map(\.text) == ["Send"])
        #expect(rig.shown.first?.fading == true)
    }

    /// The call tray went and the banner's × slid under a pointer that didn't move: its tooltip
    /// waits out the hold, then shows as for a pointer that came to rest there. One that moved
    /// there, or came after the hold, shows as ever.
    @Test func aControlThatSlidUnderAStillPointerWaitsOutTheHold() {
        let rig = Rig()
        let hide = Control("Hide")
        rig.machine.holdStill(at: rig.pointer, until: rig.now.addingTimeInterval(0.75))
        rig.machine.entered(hide)
        #expect(rig.shown.isEmpty)
        #expect(rig.waiting.map(\.delay) == [0.75 + TooltipTiming.delay])
        rig.rest()
        #expect(rig.shown.map(\.text) == ["Hide"])

        let moved = Rig()
        moved.machine.holdStill(at: moved.pointer, until: moved.now.addingTimeInterval(0.75))
        moved.pointer.x += 5
        moved.machine.entered(hide)
        #expect(moved.waiting.map(\.delay) == [TooltipTiming.delay])

        let later = Rig()
        later.machine.holdStill(at: later.pointer, until: later.now.addingTimeInterval(0.75))
        later.now = later.now.addingTimeInterval(1)
        later.machine.entered(hide)
        #expect(later.waiting.map(\.delay) == [TooltipTiming.delay])
    }

    @Test func leavingBeforeTheRestShowsNothing() {
        let rig = Rig()
        let send = Control("Send")
        rig.machine.entered(send)
        rig.machine.exited(send)
        rig.rest()
        #expect(rig.shown.isEmpty)
        #expect(!rig.monitoring)
    }

    @Test func movesToTheNextControlAtOnce() {
        let rig = Rig()
        let mic = Control("Dictate"), send = Control("Send")
        rig.machine.entered(mic)
        rig.rest()
        // Left first, then onto the next, as AppKit usually sends them.
        rig.machine.exited(mic)
        rig.now += 0.1
        rig.machine.entered(send)
        #expect(rig.shown.map(\.text) == ["Dictate", "Send"])
        #expect(rig.shown.last?.fading == false)
        // Onto the next before leaving the last.
        let stop = Control("Stop")
        rig.machine.entered(stop)
        #expect(rig.shown.last?.text == "Stop")
        rig.machine.exited(send)
        #expect(rig.machine.anchor === stop)
    }

    @Test func waitsAgainOnceTheWarmthIsGone() {
        let rig = Rig()
        let mic = Control("Dictate"), send = Control("Send")
        rig.machine.entered(mic)
        rig.rest()
        rig.machine.exited(mic)
        rig.now += TooltipTiming.warm + 0.1
        rig.machine.entered(send)
        #expect(rig.shown.count == 1)
        #expect(rig.waiting.count == 1)
    }

    @Test func aClickScrollOrKeyHidesItUntilThePointerLeaves() {
        let rig = Rig()
        let send = Control("Send"), mic = Control("Dictate")
        rig.machine.entered(send)
        rig.rest()
        rig.machine.quiet()
        #expect(rig.dismissed == 1)
        #expect(!rig.monitoring)
        // Back onto it without leaving: still quiet.
        rig.machine.entered(send)
        rig.rest()
        #expect(rig.shown.count == 1)
        // A quiet doesn't make the next control quick.
        rig.machine.entered(mic)
        #expect(rig.shown.count == 1)
        rig.machine.exited(mic)
        // Once it's left, it shows again after the rest.
        rig.machine.exited(send)
        rig.machine.entered(send)
        rig.rest()
        #expect(rig.shown.map(\.text) == ["Send", "Send"])
    }

    @Test func aPressedControlLeftAndEnteredUnderAStillPointerStaysQuiet() {
        let rig = Rig()
        let needsYou = Control("Needs You")
        rig.machine.entered(needsYou)
        rig.rest()
        rig.machine.quiet()
        // The press opens a list beside it, and AppKit says it was left and entered again.
        rig.stillOn = true
        rig.machine.exited(needsYou)
        rig.machine.entered(needsYou)
        rig.rest()
        #expect(rig.shown.count == 1)
        #expect(!rig.machine.isShowing)
        // Once the pointer has really left, it shows again after the rest.
        rig.stillOn = false
        rig.machine.exited(needsYou)
        rig.machine.entered(needsYou)
        rig.rest()
        #expect(rig.shown.map(\.text) == ["Needs You", "Needs You"])
    }

    @Test func aQuietWhileWaitingCancelsIt() {
        let rig = Rig()
        let send = Control("Send")
        rig.machine.entered(send)
        rig.machine.quiet()
        rig.rest()
        #expect(rig.shown.isEmpty)
        #expect(rig.dismissed == 0)
    }

    @Test func wordsThatGoEmptyWhileWaitingShowNothing() {
        let rig = Rig()
        let row = Control("Restart the gateway to finish")
        rig.machine.entered(row)
        row.text = ""
        rig.rest()
        #expect(rig.shown.isEmpty)
        #expect(!rig.monitoring)
    }

    @Test func wordsThatChangeWhileUpReplaceItOrHideIt() {
        let rig = Rig()
        let play = Control("Play")
        rig.machine.entered(play)
        rig.rest()
        play.text = "Pause"
        rig.machine.changed(play)
        #expect(rig.shown.map(\.text) == ["Play", "Pause"])
        play.text = ""
        rig.machine.changed(play)
        #expect(rig.dismissed == 1)
        #expect(rig.machine.anchor == nil)
    }

    @Test func showsNothingOnceThePointerHasGone() {
        let rig = Rig()
        let send = Control("Send")
        rig.machine.entered(send)
        rig.pointerOn = false
        rig.rest()
        #expect(rig.shown.isEmpty)
    }

    @Test func anotherControlLeavingChangesNothing() {
        let rig = Rig()
        let send = Control("Send"), mic = Control("Dictate")
        rig.machine.entered(send)
        rig.rest()
        rig.machine.exited(mic)
        #expect(rig.machine.isShowing)
        #expect(rig.dismissed == 0)
    }
}
