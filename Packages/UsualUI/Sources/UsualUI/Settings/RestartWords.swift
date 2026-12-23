import Foundation
import HermesKit

/// What each Restart for the plugin's install or update says, wherever it's offered: the Plugins
/// sheet, Settings › Gateway, the Mac sidebar's Needs You and `/restart` in a chat.
enum RestartWords {
    /// What's left after the plugin went in, and what this device's failing reports to it mean
    /// meanwhile.
    @MainActor static func owed(in model: AppModel) -> String {
        owed(
            away: model.push.reportsFailing, updateWaits: model.pluginRestartOwed, fresh: model.push.installedFresh,
            copies: model.push.installedCopies, canRestart: model.checkup.canRestart)
    }

    /// `away`: reports fail, so notifications think you're away. `updateWaits`: an update waits for
    /// the restart; without one, failing reports are only said to fail, since nothing says why.
    /// `copies`: the Bots each got their own copy, which the owner would otherwise take for one
    /// shared copy. `canRestart` is false for a Hermes with no restart route.
    static func owed(away: Bool, updateWaits: Bool, fresh: Bool, copies: Bool = false, canRestart: Bool) -> String {
        if away, updateWaits {
            return canRestart
                ? String(localized: "Notifications think you're away. Restart Hermes to finish the plugin update.")
                : String(
                    localized:
                        "Notifications think you're away. Restart Hermes where it runs to finish the plugin update.")
        }
        if away {
            // No button where Hermes can't be restarted from here, so one sentence fits both.
            return String(
                localized: "Notifications think you're away: the plugin keeps failing. Restarting Hermes may fix it.")
        }
        let done: String
        if fresh {
            done =
                canRestart
                ? String(localized: "Installed. Restart Hermes to finish.")
                : String(localized: "Installed. Restart Hermes where it runs to finish.")
        } else {
            done =
                canRestart
                ? String(localized: "Updated. Restart Hermes to finish.")
                : String(localized: "Updated. Restart Hermes where it runs to finish.")
        }
        guard copies else { return done }
        return done + " " + String(localized: "Each Bot has its own copy, not a link to the main Bot's.")
    }

    /// The confirm's message: the app's restart doesn't wait for running replies. `running` is how
    /// many replies and routines Hermes says are running (`GatewayCheckup.runningAtRestart`), the
    /// count `/restart` gives too; `nil` until it answers.
    static func confirm(running: Int?) -> String {
        let pause = String(localized: "Bots stop answering for a moment while Hermes restarts.")
        switch running {
        case nil:
            return String(
                localized: "Replies still running stop, and Bots stop answering for a moment while Hermes restarts.")
        case 0?:
            return pause
        case let count?:
            let stops = String(
                AttributedString(localized: "This stops ^[\(count) reply](inflect: true) still running.").characters)
            return "\(stops) \(pause)"
        }
    }
}
