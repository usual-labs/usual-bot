#if os(iOS)
    import Testing
    import UIKit

    @testable import UsualUI

    /// iPhone long-press: a tap or the start of a scroll must not report pressing.
    /// Times are injected; nothing here sleeps.
    @MainActor
    @Suite struct MessageLongPressTests {
        @Test func aTouchThatLiftsAtFiveHundredthsNeverReportsPressing() {
            let (recognizer, world) = makeRecognizer()
            recognizer.touchesBegan([], with: UIEvent())
            world.time = 0.05
            recognizer.touchesEnded([], with: UIEvent())
            recognizer.reset()
            world.fireLead()
            #expect(
                !world.reports.contains(true),
                "a tap reported pressing: \(world.reports)")
        }

        @Test func aTouchStillDownAtFifteenHundredthsReportsPressingOnce() {
            let (recognizer, world) = makeRecognizer()
            recognizer.touchesBegan([], with: UIEvent())
            #expect(
                !world.reports.contains(true),
                "pressing started when the finger landed: \(world.reports)")
            world.time = 0.15
            world.fireLead()
            #expect(world.reports.filter { $0 }.count == 1, "pressing reports: \(world.reports)")
        }

        @Test func aTouchThatMovesOffAtATenthNeverReportsPressing() {
            let (recognizer, world) = makeRecognizer()
            recognizer.touchesBegan([], with: UIEvent())
            world.time = 0.10
            recognizer.touchesMoved([], with: UIEvent())
            recognizer.reset()
            world.fireLead()
            #expect(
                !world.reports.contains(true),
                "a scroll reported pressing: \(world.reports)")
        }

        @Test func afterTheHoldBeginsPressingIsFalse() {
            let (recognizer, world) = makeRecognizer()
            recognizer.touchesBegan([], with: UIEvent())
            world.time = 0.15
            world.fireLead()
            recognizer.holdBegan()
            #expect(world.reports.last == false, "pressing after the hold: \(world.reports)")
        }

        @Test func resetCancelsAPendingLead() {
            let (recognizer, world) = makeRecognizer()
            recognizer.touchesBegan([], with: UIEvent())
            recognizer.reset()
            world.time = 0.15
            world.fireLead()
            #expect(
                !world.reports.contains(true),
                "a cancelled lead still reported pressing: \(world.reports)")
        }

        private func makeRecognizer() -> (MessageLongPress.Recognizer, World) {
            let world = World()
            let recognizer = MessageLongPress.Recognizer()
            recognizer.lead.now = { [world] in world.time }
            recognizer.lead.schedule = { [world] _, work in
                world.pending = work
                return { world.pending = nil }
            }
            recognizer.pressing = { [world] down in world.reports.append(down) }
            return (recognizer, world)
        }

        @MainActor
        private final class World {
            var time: TimeInterval = 0
            var reports: [Bool] = []
            var pending: (() -> Void)?

            func fireLead() {
                pending?()
                pending = nil
            }
        }
    }
#endif
