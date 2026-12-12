import Foundation

extension AppModel {
    /// Who waits for your OK on a messaging app, read each time the link comes up; the platforms
    /// too, once Settings has shown them.
    func readMessaging() {
        let messaging = messaging
        Task {
            await messaging.refreshPairing()
            if messaging.phase == .ready { await messaging.refresh() }
        }
    }

    /// `pairing.changed`: someone asked, or was let in, elsewhere too. `platforms.changed`: an app
    /// connected or dropped; reread only once Settings has shown the list.
    func messagingChanged(_ type: String) {
        let messaging = messaging
        if type == "pairing.changed" {
            Task { await messaging.refreshPairing() }
        } else if messaging.phase == .ready {
            Task { await messaging.refresh() }
        }
    }

    /// The Bot that pairing requests and messaging apps belong to: the main one, `default`, which
    /// may be hidden from the sidebar.
    public var messagingBot: Contact? {
        contacts.first(where: \.isMainBot) ?? hiddenBots.first(where: \.isMainBot)
    }

    /// What "Set up with Hermes" asks the main Bot, in Ask Hermes (`askHermes(_:command:)`), for a
    /// platform without built-in steps. Ask Hermes adds the line about plans, approval and keys.
    public static func messagingSetupRequest(for platform: MessagingPlatform) -> String {
        String(localized: "Connect \(platform.name) so I can message my Bots there.")
    }

    /// What Ask Hermes asks the main Bot for a catalog app Hermes won't install from the app, such
    /// as when its installs are turned off.
    public static func messagingInstallRequest(for app: MessagingCatalogApp) -> String {
        String(localized: "Install \(app.title) and connect it so I can message my Bots there.")
    }
}
