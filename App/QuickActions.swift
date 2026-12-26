import AppIntents
import Foundation
import HermesKit

#if os(iOS)
    import UIKit
#endif

/// The app icon's quick actions on iPhone (Waiting on you, New Message, your latest Bots), and the
/// Bot names Siri's phrases offer, on both platforms. Each quick action is a `usualbot://` link
/// (`AppLink`), so it does what that link does.
@MainActor
enum QuickActions {
    /// The model the actions open things in; set in `UsualBotApp.init`.
    static var model: AppModel?

    private static let linkKey = "link"
    /// iOS shows four quick actions under an app's own.
    private static let limit = 4

    /// Brings the quick actions and Siri's Bot names up to date: when the app leaves the screen,
    /// and once it has read what it last knew at launch. Not on every roster read: neither is seen
    /// while the app is in front.
    static func refresh() {
        UsualBotShortcuts.updateAppShortcutParameters()
        #if os(iOS)
            guard let model, model.isSignedIn else {
                UIApplication.shared.shortcutItems = []
                return
            }
            UIApplication.shared.shortcutItems = items(for: model.shortcutChats)
        #endif
    }

    #if os(iOS)
        static func items(for chats: [Contact]) -> [UIApplicationShortcutItem] {
            var items: [UIApplicationShortcutItem] = []
            let waiting = chats.filter { $0.activity == .needsYou }
            if let first = waiting.first {
                items.append(
                    item(
                        "waiting", title: String(localized: "Waiting on You"),
                        subtitle: waiting.count == 1 ? first.name : String(localized: "\(waiting.count) chats"),
                        icon: "exclamationmark.bubble", link: URL(string: "usualbot://waiting")))
            }
            items.append(
                item(
                    "new", title: String(localized: "New Message"), subtitle: nil, icon: "square.and.pencil",
                    link: URL(string: "usualbot://new")))
            let recent = chats.filter { $0.kind == .agent }
                .sorted { ($0.lastActive ?? .distantPast) > ($1.lastActive ?? .distantPast) }
                .prefix(max(limit - items.count, 0))
            for bot in recent {
                items.append(
                    item("chat", title: bot.name, subtitle: nil, icon: "bubble.left", link: AppLink.url(chat: bot.id)))
            }
            return items
        }

        private static func item(
            _ type: String, title: String, subtitle: String?, icon: String, link: URL?
        ) -> UIApplicationShortcutItem {
            UIApplicationShortcutItem(
                type: "labs.usual.UsualBot.\(type)", localizedTitle: title, localizedSubtitle: subtitle,
                icon: UIApplicationShortcutIcon(systemImageName: icon),
                userInfo: link.map { [linkKey: $0.absoluteString as NSString] })
        }

        /// Opens what a quick action links to. Answers whether it was one of ours.
        @discardableResult
        static func perform(_ item: UIApplicationShortcutItem) -> Bool {
            guard let link = item.userInfo?[linkKey] as? String, let url = URL(string: link), let model else {
                return false
            }
            model.open(url)
            return true
        }
    #endif
}

#if os(iOS)
    /// Hears the app icon's quick actions, which iOS gives the scene rather than SwiftUI. SwiftUI
    /// still runs the scene; this only adds the two calls (`AppDelegate` names it).
    final class QuickActionSceneDelegate: NSObject, UIWindowSceneDelegate {
        func scene(
            _ scene: UIScene, willConnectTo session: UISceneSession,
            options connectionOptions: UIScene.ConnectionOptions
        ) {
            // Launched from a quick action: the app wasn't running.
            if let item = connectionOptions.shortcutItem { QuickActions.perform(item) }
            if connectionOptions.notificationResponse != nil {
                Diagnostics.launchOpener = "push"
            } else if Diagnostics.launchOpener == "unknown" {
                Diagnostics.launchOpener = "person"
            }
            Diagnostics.launchState = "active"
        }

        func windowScene(
            _ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
            completionHandler: @escaping (Bool) -> Void
        ) {
            completionHandler(QuickActions.perform(shortcutItem))
        }
    }
#endif
