#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The limit notice's presses, with real AppKit clicks in an offscreen window: Switch Model
    /// and the text open the model list, the ✕ only hides the warning, and without a model list
    /// to open nothing in the strip opens one.
    @MainActor @Suite(.serialized)
    struct PlanLimitNoticeClickTests {
        @MainActor private final class Opens {
            var count = 0

            /// The notice's model list, counting each time it's asked open and never opening it.
            var switching: PlanLimitNotice.Switching {
                PlanLimitNotice.Switching(
                    thread: ChatThread.sample("forge", state: ThreadState(history: [], running: false)),
                    agentName: "Forge",
                    isOpen: Binding(get: { false }, set: { if $0 { self.count += 1 } }))
            }
        }

        private static let width: CGFloat = 360
        private let now = Date.now

        private func warning(_ percent: Double) throws -> PlanLimitWarning {
            let provider = ModelProvider(
                slug: "anthropic", name: "Anthropic", models: ["claude-sonnet-5-5"],
                limits: [PlanLimit(label: "Current week", usedPercent: percent, resetsAt: now + 3 * 86_400)])
            return try #require(PlanLimitWarning(provider: provider, model: "claude-sonnet-5-5"))
        }

        /// The notice in a window of its own, at its own height, with its dismissals in `store`.
        private func host(_ notice: PlanLimitNotice, store: UserDefaults) -> (NSWindow, NSView, CGFloat) {
            let view = notice.defaultAppStorage(store).frame(width: Self.width)
            let height = NSHostingView(rootView: view).fittingSize.height
            let window = NSWindow(
                contentRect: NSRect(x: -10_000, y: -10_000, width: Self.width, height: height),
                styleMask: [.borderless], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(rootView: view.frame(height: height))
            host.frame = NSRect(x: 0, y: 0, width: Self.width, height: height)
            window.contentView = host
            window.orderFrontRegardless()
            host.layoutSubtreeIfNeeded()
            return (window, host, height)
        }

        /// A click at `x`, halfway down the strip.
        private func click(x: CGFloat, height: CGFloat, in window: NSWindow, host: NSView) {
            let point = host.convert(CGPoint(x: x, y: height / 2), to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(
                    with: type, location: point, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
                window.sendEvent(event)
            }
        }

        private func store() -> (UserDefaults, String) {
            let name = "PlanLimitNoticeClickTests-\(UUID().uuidString)"
            return (UserDefaults(suiteName: name)!, name)
        }

        /// From the strip's trailing edge: its 8 pt inset, the ✕'s 22 pt and the 8 pt gap, then
        /// a few points into Switch Model.
        private static let switchModelX = width - 8 - 22 - 8 - 6
        private static let closeX = width - 8 - 11
        private static let textX: CGFloat = 60

        @Test func theWarningsTextAndButtonOpenTheListAndItsCrossOnlyHidesIt() throws {
            let warning = try warning(92)
            let (defaults, name) = store()
            defer { UserDefaults().removePersistentDomain(forName: name) }
            let opens = Opens()
            let notice = PlanLimitNotice(
                warning: warning, text: "You've used 92% of Anthropic's weekly limit.", switching: opens.switching)
            let (window, host, height) = host(notice, store: defaults)
            defer { window.close() }

            click(x: Self.textX, height: height, in: window, host: host)
            #expect(opens.count == 1)
            click(x: Self.switchModelX, height: height, in: window, host: host)
            #expect(opens.count == 2)
            click(x: Self.closeX, height: height, in: window, host: host)
            #expect(opens.count == 2)
            #expect(
                PlanLimitNotice.isDismissed(warning, in: defaults.string(forKey: PlanLimitNotice.dismissedKey) ?? ""))
        }

        @Test func aUsedUpLimitsButtonSitsAtTheEnd() throws {
            let (defaults, name) = store()
            defer { UserDefaults().removePersistentDomain(forName: name) }
            let opens = Opens()
            let notice = PlanLimitNotice(
                warning: try warning(100), text: "Anthropic's weekly limit is used up.", switching: opens.switching)
            let (window, host, height) = host(notice, store: defaults)
            defer { window.close() }
            click(x: Self.width - 14 - 6, height: height, in: window, host: host)
            #expect(opens.count == 1)
            click(x: Self.textX, height: height, in: window, host: host)
            #expect(opens.count == 2)
        }

        /// A room's notice, or a chat's with nothing to switch to: no button, and the text and the
        /// ✕ do what they did.
        @Test func withoutAListTheCrossStillHidesIt() throws {
            let warning = try warning(92)
            let (defaults, name) = store()
            defer { UserDefaults().removePersistentDomain(forName: name) }
            let notice = PlanLimitNotice(warning: warning, text: "You've used 92% of Anthropic's weekly limit.")
            let (window, host, height) = host(notice, store: defaults)
            defer { window.close() }
            click(x: Self.textX, height: height, in: window, host: host)
            click(x: Self.closeX, height: height, in: window, host: host)
            #expect(
                PlanLimitNotice.isDismissed(warning, in: defaults.string(forKey: PlanLimitNotice.dismissedKey) ?? ""))
        }
    }
#endif
