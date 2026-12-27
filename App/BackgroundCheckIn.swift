#if os(iOS)
    import BackgroundTasks
    import HermesKit
    import SwiftUI
    import UIKit

    /// Keeps iPhone notifications going for as long as iOS allows. Leaving keeps the socket open for
    /// iOS's short grace period, so a quick look at another app comes back without reconnecting; a
    /// reply running holds it until it ends. After that the app can only ask to be woken, and iOS
    /// picks when.
    @MainActor
    @Observable
    final class BackgroundLink {
        /// Also listed in `Config/Info.plist`, or scheduling it fails.
        nonisolated static let checkInID = "labs.usual.UsualBot.check-in"

        /// Sooner is pointless: iOS treats this as the earliest, and usually waits far longer.
        private static let checkInterval: TimeInterval = 15 * 60
        /// iOS gives about 30 s, and ends the app if it overruns.
        private static let graceLimit: Duration = .seconds(25)
        /// How long the socket outlives leaving with nothing running: long enough for a quick
        /// trip to another app, short enough not to keep the radio up for nothing.
        private static let returnWindow: Duration = .seconds(20)

        /// How long a notification's wake may spend loading its chat. iOS gives about 30 s in all.
        private static let wakeLimit: Duration = .seconds(20)
        /// How long the link stays up after a notification woke the app, so tapping it soon finds the
        /// chat connected. Short: iOS wakes an app less often the more each wake costs.
        private static let wakeHold: Duration = .seconds(15)

        private let model: AppModel
        /// Stops what a suspended app can't keep, once the app has let go of the gateway.
        private let suspend: @MainActor () -> Void
        @ObservationIgnored private var hold: Task<Void, Never>?
        @ObservationIgnored private var grace = UIBackgroundTaskIdentifier.invalid
        /// When `hold` started, for its diagnostics line.
        @ObservationIgnored private var heldSince: ContinuousClock.Instant?
        /// Counts notification wakes, so only the latest closes the link they share.
        @ObservationIgnored private var wakes = 0
        /// Siri and Shortcuts actions running, so only the last lets go of the link they share.
        @ObservationIgnored private var shortcuts = 0

        init(model: AppModel, suspend: @escaping @MainActor () -> Void) {
            self.model = model
            self.suspend = suspend
            model.callHoldEnded = { [weak self] in self?.callReleased() }
        }

        func sceneChanged(to phase: ScenePhase) {
            guard phase == .background else {
                endHold(why: "back")
                model.setForeground(true)
                return
            }
            // Now, not once a running reply lets the app go: a locked iPhone stops the write.
            model.drafts.save()
            model.saveCacheNow()
            scheduleCheckIn()
            guard hold == nil else { return }
            // Which chat the model still counts as on screen while the link is held: none, once the
            // window stopped looking (`LooksAtWindow`).
            heldSince = .now
            Trace.event(
                "app.hold",
                Trace.fields(
                    "phase=start", "running=\(model.isWorking ? 1 : 0)",
                    "shown=\(model.visibleContactID.map(Trace.tag) ?? "none")"))
            grace = UIApplication.shared.beginBackgroundTask { [weak self] in
                MainActor.assumeIsolated {
                    // Let go first: Tailscale's stop begins its own hold while this one still runs.
                    self?.letGo()
                    self?.endHold(why: "expired")
                }
            }
            hold = Task { [weak self, model] in
                let deadline = ContinuousClock.now + Self.graceLimit
                if !model.isWorking { try? await Task.sleep(for: Self.returnWindow) }
                // A reply that started meanwhile, a routine's say, gets what's left.
                await model.finishWork(within: deadline - .now)
                guard !Task.isCancelled else { return }
                self?.letGo()
                self?.endHold(why: "let_go")
            }
        }

        /// iOS woke the app, which may have launched just for this.
        func checkIn() async {
            scheduleCheckIn()
            // A Shortcut running now holds the link, and the check-in's reconnect would cut it.
            guard shortcuts == 0, model.callsRunning == 0 else { return }
            if UIApplication.shared.applicationState == .background { model.setForeground(false) }
            await model.checkIn()
            // A chat that started waiting on you shows on the app icon's quick actions.
            QuickActions.refresh()
            if UIApplication.shared.applicationState == .background, model.callsRunning == 0 { suspend() }
        }

        /// A notification woke the app (the relay's `wake`): loads its chat and holds the link a
        /// moment for the tap. Nothing to do while the app is on screen, or still holding the link
        /// after you left it, as the message comes over that.
        func woken(by news: PushRelay.News) async {
            guard UIApplication.shared.applicationState == .background, hold == nil else { return }
            wakes += 1
            let wake = wakes
            let start = ContinuousClock.now
            // Launched just for this, the model still thinks it's on screen.
            model.setForeground(false)
            await model.warmUp(news.chat, on: news.gateway, within: Self.wakeLimit)
            QuickActions.refresh()
            try? await Task.sleep(until: start + Self.wakeHold)
            // You came in, left again into `hold`, or a newer wake holds the link now.
            // Nor while a Shortcut still uses it.
            guard wake == wakes, shortcuts == 0, model.callsRunning == 0, hold == nil,
                UIApplication.shared.applicationState == .background
            else { return }
            if model.endWarmUp() { suspend() }
        }

        /// Runs a Siri or Shortcuts action. iOS may have launched the app in the background just for
        /// it: the link it connects closes again when the last one ends, unless you came to the app
        /// or it's still held after you left it.
        func shortcut(_ work: @MainActor () async throws -> Void) async throws {
            let away = UIApplication.shared.applicationState == .background && hold == nil
            if away { model.setForeground(false) }
            shortcuts += 1
            model.shortcutsRunning = shortcuts
            defer {
                shortcuts -= 1
                model.shortcutsRunning = shortcuts
                // Nor while a notification's answer still uses the link; its own end lets go.
                if away, shortcuts == 0, hold == nil, !model.isAnsweringNotification, model.callsRunning == 0,
                    UIApplication.shared.applicationState == .background, model.endShortcut()
                {
                    suspend()
                }
            }
            try await work()
        }

        /// You answered a notification without opening the app: the model connects for it, and the
        /// link goes again after, as after a wake. While the app is still holding the link after you
        /// left it, that link carries it.
        func whileAnswering(_ answer: @MainActor () async -> NotificationOutcome) async -> NotificationOutcome {
            let away = UIApplication.shared.applicationState == .background
            guard away, hold == nil else { return await answer() }
            wakes += 1
            let wake = wakes
            // Launched just for this, the model still thinks it's on screen.
            model.setForeground(false)
            let outcome = await answer()
            // You came in, left again into `hold`, or a newer wake or answer holds the link now.
            // Nor while a Shortcut still uses it.
            if wake == wakes, shortcuts == 0, model.callsRunning == 0, hold == nil,
                UIApplication.shared.applicationState == .background, model.endWarmUp()
            {
                suspend()
            }
            return outcome
        }

        private func letGo() {
            // A notification's answer still running keeps the link; its own end lets go.
            guard !model.isAnsweringNotification else { return }
            // A live call keeps the socket and Tailscale: the reply and your words still go
            // through the chat link. Mark the app away so the chat isn't read while locked.
            if model.callsRunning > 0 {
                model.setForeground(false)
                return
            }
            model.setForeground(false)
            suspend()
        }

        /// The last call ended while the phone is still locked or another app is in front: the
        /// usual 20 s / 25 s path, as if you had just left.
        private func callReleased() {
            guard UIApplication.shared.applicationState == .background, hold == nil else { return }
            sceneChanged(to: .background)
        }

        private func endHold(why: String) {
            if let heldSince {
                let held = Int((ContinuousClock.now - heldSince) / .milliseconds(1))
                Trace.event("app.hold", Trace.fields("phase=end", "why=\(why)", "held_ms=\(held)"))
                self.heldSince = nil
            }
            hold?.cancel()
            hold = nil
            guard grace != .invalid else { return }
            UIApplication.shared.endBackgroundTask(grace)
            grace = .invalid
        }

        private func scheduleCheckIn() {
            let request = BGAppRefreshTaskRequest(identifier: Self.checkInID)
            request.earliestBeginDate = Date(timeIntervalSinceNow: Self.checkInterval)
            try? BGTaskScheduler.shared.submit(request)
        }
    }
#endif
