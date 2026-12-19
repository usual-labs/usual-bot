import SwiftUI

extension View {
    /// Keeps `isLooking` on whether you're at this window, for what's meant for someone who isn't.
    func tracksLooking(_ isLooking: Binding<Bool>) -> some View {
        modifier(LooksAtWindow(isLooking: isLooking))
    }
}

private struct LooksAtWindow: ViewModifier {
    @Binding var isLooking: Bool
    @Environment(\.scenePhase) private var scenePhase
    /// Behind the lock's cover, nothing is seen.
    @Environment(\.appIsLocked) private var isLocked
    #if os(macOS)
        @State private var screenIsAsleep = false
    #endif

    func body(content: Content) -> some View {
        content
            .onChange(of: scenePhase, initial: true) { update() }
            .onChange(of: isLocked) { update() }
            #if os(macOS)
                // A Mac window behind another app stays `.active`.
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                    update()
                }
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didResignActiveNotification)) { _ in
                    isLooking = false
                }
                // Left in front and walked away from, a Mac mustn't silence your phone.
                .onReceive(workspaceEvents(NSWorkspace.screensDidSleepNotification)) { _ in
                    screenIsAsleep = true
                    update()
                }
                .onReceive(workspaceEvents(NSWorkspace.screensDidWakeNotification)) { _ in
                    screenIsAsleep = false
                    update()
                }
            #endif
            #if DEBUG && os(macOS)
                .onChange(of: StandInActive.shared.active) { update() }
            #endif
    }

    private func update() {
        #if DEBUG && os(macOS)
            if let active = StandInActive.shared.active {
                isLooking = active
                return
            }
        #endif
        #if os(macOS)
            isLooking = scenePhase == .active && NSApp.isActive && !screenIsAsleep && !isLocked
        #else
            isLooking = scenePhase == .active && !isLocked
        #endif
    }

    #if os(macOS)
        private func workspaceEvents(_ name: Notification.Name) -> NotificationCenter.Publisher {
            NSWorkspace.shared.notificationCenter.publisher(for: name)
        }
    #endif
}

#if DEBUG && os(macOS)
    /// For `USUALBOT_LOOK_BENCH`: the app turning inactive and active again, without coming to the
    /// front. Set, it stands in for both the window's active look (`appearsActive`, below the main
    /// window's root) and whether you're at the window; `nil` leaves both to macOS.
    @MainActor @Observable public final class StandInActive {
        public static let shared = StandInActive()
        public var active: Bool?
    }

    extension View {
        /// Below here, `appearsActive` is `StandInActive`'s while it's set.
        func standInActive() -> some View { modifier(StandInActiveLook()) }
    }

    private struct StandInActiveLook: ViewModifier {
        @Environment(\.appearsActive) private var appearsActive

        func body(content: Content) -> some View {
            content.environment(\.appearsActive, StandInActive.shared.active ?? appearsActive)
        }
    }
#endif
