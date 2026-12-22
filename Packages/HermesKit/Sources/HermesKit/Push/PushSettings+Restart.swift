import Foundation

/// Whether the plugin's update waits for Hermes to restart. Hermes 1.0.3 and later load an updated
/// plugin into the running gateway and answer `restart_required: false`, but on 12-21 that left the
/// plugin's routes calling code the process didn't have, and every presence report failed until a
/// restart. So an install or update from the app is owed a restart until Hermes has had one, and
/// the plugin says so itself after an update made any other way.
extension PushSettings {
    /// What installing or updating the plugin waits for: Hermes restarting.
    public var restartOwed: Bool { pluginSaysRestart || installedUnder != nil }

    /// The app has just installed (`fresh`) or updated the plugin, and read it again: owed until
    /// another Hermes process answers.
    func installed(fresh: Bool) {
        installedUnder = .some(pluginProcess)
        installedFresh = fresh
    }

    /// The app restarted Hermes.
    func hermesRestarted() {
        installedUnder = nil
        pluginSaysRestart = false
    }

    /// What `/settings` said about the process. A different process than the install's is a restart;
    /// so is the first answer with one when the install's had none, from a route Hermes hadn't
    /// loaded again (before 1.0.3, an update runs only after a restart).
    func heard(restartOwed: Bool?, process: String?) {
        pluginSaysRestart = restartOwed == true
        pluginProcess = process
        if case .some(let before) = installedUnder, let process, process != before { installedUnder = nil }
    }

    /// A presence report went through (`nil`) or failed. A 409 is the plugin saying its routes met
    /// older code; a run of other answers from the gateway says much the same. Being offline isn't.
    func reported(_ error: (any Error)?) {
        guard let error else {
            failedReports = 0
            reportsFailing = false
            return
        }
        switch error {
        case GatewayError.http(status: 409, _):
            reportsFailing = true
        case GatewayError.http(let status, _) where status >= 500:
            failedReports += 1
            if failedReports >= Self.failuresToSay { reportsFailing = true }
        default:
            break
        }
    }

    /// Reports go every few seconds while you use the app, so three in a row is a few seconds' worth.
    static let failuresToSay = 3

    func forgetRestart() {
        pluginSaysRestart = false
        pluginProcess = nil
        installedUnder = nil
        installedFresh = false
        reportsFailing = false
        failedReports = 0
    }
}
