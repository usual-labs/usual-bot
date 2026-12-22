import Foundation
import HermesKit

/// What each Restart for the plugin's install or update says, wherever it's offered: the Plugins
/// sheet, Settings › Gateway, the Mac sidebar's Needs You and `/restart` in a chat.
enum RestartWords {
    /// What's left after the plugin went in, and what this device's failing reports to it mean
    /// meanwhile. `canRestart` is false for a Hermes with no restart route.
    @MainActor static func owed(_ push: PushSettings, canRestart: Bool) -> String {
        if push.reportsFailing {
            return canRestart
                ? String(localized: "Notifications think you're away. Restart Hermes to finish the plugin update.")
                : String(
                    localized:
                        "Notifications think you're away. Restart Hermes where it runs to finish the plugin update.")
        }
        if push.installedFresh {
            return canRestart
                ? String(localized: "Installed. Restart Hermes to finish.")
                : String(localized: "Installed. Restart Hermes where it runs to finish.")
        }
        return canRestart
            ? String(localized: "Updated. Restart Hermes to finish.")
            : String(localized: "Updated. Restart Hermes where it runs to finish.")
    }

    /// The confirm's message: the app's restart doesn't wait for running replies.
    static let confirm = String(
        localized: "Replies still running stop, and Bots stop answering for a moment while Hermes restarts.")
}
