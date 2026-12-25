import Foundation

/// When an iPhone message may shrink for a hold. The shrink is a sign the hold is being
/// recognised, so it waits until the finger has stayed down; a tap or a scroll never gets there.
/// The hold itself stays longer than this lead, so the menu still comes after the shrink.
enum MessagePressTiming {
    static let lead: TimeInterval = 0.15
    static let hold: TimeInterval = 0.3
}

/// Answers whether the lead is showing from the touch-down time, the current time, and whether
/// the touch ended or moved. Tests pass those in; nothing here reads the clock.
struct MessagePressLead: Equatable {
    private(set) var downAt: TimeInterval?
    private(set) var endedOrMoved = false
    private(set) var holdBegan = false

    mutating func touchDown(at time: TimeInterval) {
        downAt = time
        endedOrMoved = false
        holdBegan = false
    }

    mutating func endedOrMovedOff() {
        endedOrMoved = true
    }

    mutating func beganHold() {
        holdBegan = true
    }

    mutating func reset() {
        downAt = nil
        endedOrMoved = false
        holdBegan = false
    }

    /// True only while the finger is still down, the hold has not begun, and the lead has passed.
    func isShowing(at now: TimeInterval) -> Bool {
        guard let downAt, !endedOrMoved, !holdBegan else { return false }
        return now - downAt >= MessagePressTiming.lead
    }
}

/// Drives the shrink from `MessagePressLead`. The recognizer owns the timer; tests fire it
/// themselves at an injected time, and `reset()` cancels a lead that has not fired.
final class MessagePressLeadDriver {
    var pressing: ((Bool) -> Void)?
    private(set) var lead = MessagePressLead()
    var now: () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }
    /// Starts the lead and returns a cancel. Tests replace this so they never sleep.
    var schedule: (TimeInterval, @escaping () -> Void) -> () -> Void = { delay, work in
        let item = DispatchWorkItem(block: work)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
        return { item.cancel() }
    }
    private var cancel: (() -> Void)?
    private var reported = false

    func touchDown() {
        cancelPending()
        lead.touchDown(at: now())
        reported = false
        cancel = schedule(MessagePressTiming.lead) { [weak self] in
            self?.showIfReady()
        }
    }

    func endedOrMoved() {
        cancelPending()
        lead.endedOrMovedOff()
        report(false)
    }

    func holdBegan() {
        cancelPending()
        lead.beganHold()
        report(false)
    }

    func reset() {
        cancelPending()
        lead.reset()
        report(false)
    }

    /// Shows the shrink if the lead says so at `now`. The scheduled work and tests both call this.
    func showIfReady() {
        guard lead.isShowing(at: now()) else { return }
        report(true)
    }

    private func cancelPending() {
        cancel?()
        cancel = nil
    }

    private func report(_ down: Bool) {
        guard reported != down else { return }
        reported = down
        pressing?(down)
    }
}
