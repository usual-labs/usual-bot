import Foundation
import Testing

@testable import UsualUI

/// The iPhone hold's shrink: times are injected, so nothing here sleeps.
@MainActor
@Suite struct MessagePressLeadTests {
    @Test func theLeadStaysShorterThanTheHold() {
        #expect(MessagePressTiming.lead < MessagePressTiming.hold)
    }

    @Test func aTouchThatLiftsAtFiveHundredthsNeverReportsPressing() {
        let world = World()
        world.driver.touchDown()
        world.time = 0.05
        world.driver.endedOrMoved()
        world.fireLead()
        #expect(!world.reports.contains(true), "a tap reported pressing: \(world.reports)")
        #expect(!world.driver.lead.isShowing(at: 0.05))
    }

    @Test func aTouchStillDownAtFifteenHundredthsReportsPressingOnce() {
        let world = World()
        world.driver.touchDown()
        #expect(!world.reports.contains(true), "pressing started when the finger landed: \(world.reports)")
        world.time = 0.15
        world.fireLead()
        world.fireLead()
        #expect(world.reports.filter { $0 }.count == 1, "pressing reports: \(world.reports)")
        #expect(world.driver.lead.isShowing(at: 0.15))
    }

    @Test func aTouchThatMovesOffAtATenthNeverReportsPressing() {
        let world = World()
        world.driver.touchDown()
        world.time = 0.10
        world.driver.endedOrMoved()
        world.fireLead()
        #expect(!world.reports.contains(true), "a scroll reported pressing: \(world.reports)")
        #expect(!world.driver.lead.isShowing(at: 0.10))
    }

    @Test func afterTheHoldBeginsPressingIsFalse() {
        let world = World()
        world.driver.touchDown()
        world.time = 0.15
        world.fireLead()
        world.driver.holdBegan()
        #expect(world.reports.last == false, "pressing after the hold: \(world.reports)")
        #expect(!world.driver.lead.isShowing(at: 0.15))
    }

    @Test func resetCancelsAPendingLead() {
        let world = World()
        world.driver.touchDown()
        world.driver.reset()
        world.time = 0.15
        world.fireLead()
        #expect(!world.reports.contains(true), "a cancelled lead still reported pressing: \(world.reports)")
        #expect(!world.driver.lead.isShowing(at: 0.15))
    }

    @MainActor
    private final class World {
        var time: TimeInterval = 0
        var reports: [Bool] = []
        var pending: (() -> Void)?
        let driver = MessagePressLeadDriver()

        init() {
            driver.now = { [weak self] in self?.time ?? 0 }
            driver.schedule = { [weak self] _, work in
                self?.pending = work
                return { self?.pending = nil }
            }
            driver.pressing = { [weak self] down in self?.reports.append(down) }
        }

        func fireLead() {
            pending?()
            pending = nil
            driver.showIfReady()
        }
    }
}
