import HermesKit
import os

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Asks Apple for this install's push token and hands it to the relay. Only a build with a relay
/// address and the push entitlement asks; others would just be refused.
@MainActor
final class PushRegistration: NSObject {
    static var relay: PushRelay?
    /// Set by the iPhone app: a notification woke it, to load that chat before you tap it.
    static var woken: ((PushRelay.News) async -> Void)?
    /// Set by the iPhone app: a Bot asked this phone for something, to answer in the background.
    static var phoneWoken: (@MainActor (PushRelay.PhoneWake) async -> Bool)?

    static func start(_ relay: PushRelay) {
        self.relay = relay
        guard relay.isAvailable else { return }
        #if os(macOS)
            NSApplication.shared.registerForRemoteNotifications()
        #else
            UIApplication.shared.registerForRemoteNotifications()
        #endif
    }

    static func received(_ token: Data) {
        guard let relay else { return }
        Task { await relay.received(token: token) }
    }

    static func failed(_ error: Error) {
        relay?.failedToRegister(error)
    }

    /// A push that woke the app: a silent one from the gateway because you read a chat on another
    /// device, so its notifications go, because a prompt it told you about settled, or because a
    /// Bot asked this phone for something; or a notification, whose chat loads. Answers whether it
    /// did anything.
    static func received(_ userInfo: [AnyHashable: Any]) async -> Bool {
        if let settled = PushRelay.promptSettled(in: userInfo) {
            Trace.event("push.received", "kind=settled")
            await AgentNotifications.shared.withdraw(prompt: settled.prompt, on: settled.gateway)
            return true
        }
        if let wake = PushRelay.phoneWake(in: userInfo) {
            Trace.event("push.received", "kind=phone")
            return await phoneWoken?(wake) ?? false
        }
        let read = PushRelay.chatReadElsewhere(in: userInfo)
        Trace.event("push.received", read != nil ? "kind=read" : "kind=news")
        if let read {
            await AgentNotifications.shared.clear(read.chat, on: read.gateway)
            return true
        }
        guard let news = PushRelay.news(in: userInfo), let woken else { return false }
        await woken(news)
        return true
    }
}

#if os(macOS)
    final class AppDelegate: NSObject, NSApplicationDelegate {
        func application(_ application: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
            PushRegistration.received(token)
        }

        func application(_ application: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
            PushRegistration.failed(error)
        }

        func application(_ application: NSApplication, didReceiveRemoteNotification userInfo: [String: Any]) {
            Task { _ = await PushRegistration.received(userInfo) }
        }
    }
#else
    final class AppDelegate: NSObject, UIApplicationDelegate {
        func application(
            _ application: UIApplication,
            didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
        ) -> Bool {
            if launchOptions?[.remoteNotification] != nil {
                Diagnostics.launchOpener = "push"
            } else if ProcessInfo.processInfo.environment["ActivePrewarm"] != nil {
                Diagnostics.launchOpener = "prewarm"
            } else if application.applicationState == .background {
                Diagnostics.launchOpener = "checkin"
            } else {
                Diagnostics.launchOpener = "person"
            }
            Diagnostics.launchState =
                application.applicationState == .active
                ? "active" : application.applicationState == .inactive ? "inactive" : "background"
            if Diagnostics.isRecording {
                Trace.event(
                    "launch.this",
                    "opener=\(Diagnostics.launchOpener) state=\(Diagnostics.launchState)")
            }
            return true
        }

        /// The window's scene also hears the app icon's quick actions (`QuickActionSceneDelegate`).
        func application(
            _ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession,
            options: UIScene.ConnectionOptions
        ) -> UISceneConfiguration {
            let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
            configuration.delegateClass = QuickActionSceneDelegate.self
            return configuration
        }

        func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
            PushRegistration.received(token)
        }

        func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
            PushRegistration.failed(error)
        }

        /// iOS wakes the app for this in the background (`remote-notification` in Info.plist), unless
        /// you swiped it away in the app switcher. Not the `async` form, as for notification taps
        /// (`AgentNotifications`).
        func application(
            _ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
            fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
        ) {
            Task {
                completionHandler(await PushRegistration.received(userInfo) ? .newData : .noData)
            }
        }
    }
#endif
