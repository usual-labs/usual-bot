import Foundation

/// What `/restart` needs from the app: how many replies and routines are running, and the same
/// restart as Settings' Restart (`GatewayCheckup.restartToFinish`).
struct HermesRestarter {
    enum Outcome: Equatable {
        case restarted
        /// This Hermes has no restart route.
        case cantFromHere
        case failed(String)
    }

    let runningWork: @MainActor () async -> Int?
    let restart: @MainActor () async -> Outcome
}

/// `/restart` in a chat. Hermes runs it only in a messaging app's chat (`gateway_only`): from Usual
/// Bot's, Hermes would hand it to the Bot as words, or refuse it. A Bot can't restart the Hermes it
/// runs on either, so the messages drafted for a Bot ask you to send it (`BotRestart`), and Usual Bot
/// runs it itself. Hermes's own drains running replies first; this one stops them, so when any are
/// running it says so and waits for `/restart` again.
extension ChatThread {
    nonisolated static func isRestart(_ text: String) -> Bool {
        text.split(whereSeparator: \.isWhitespace).first?.lowercased() == "/restart"
    }

    /// How long a second `/restart` counts as the answer to the first's warning.
    static let restartArmedFor: TimeInterval = 120

    func runRestart(_ text: String) {
        guard let restarter else { return }
        state.showCommand(text)
        Task {
            let armed = restartArmedAt.map { Date.now.timeIntervalSince($0) < Self.restartArmedFor } ?? false
            restartArmedAt = nil
            if !armed {
                let running = await restarter.runningWork()
                if running != 0 {
                    restartArmedAt = .now
                    state.addNotice(Self.restartWarning(running: running))
                    return
                }
            }
            state.addNotice(String(localized: "Restarting Hermes. Your chats reconnect when it's back."))
            switch await restarter.restart() {
            case .restarted: state.addNotice(String(localized: "Hermes restarted."))
            case .cantFromHere:
                state.addNotice(String(localized: "Usual Bot can't restart this Hermes. Restart it where it runs."))
            case .failed(let problem): state.addNotice(problem)
            }
        }
    }

    /// `nil` when Hermes didn't say how many are running.
    nonisolated static func restartWarning(running: Int?) -> String {
        guard let running else {
            return String(localized: "A restart stops replies still running. Send /restart again to restart.")
        }
        return String(
            AttributedString(
                localized:
                    "^[\(running) reply](inflect: true) still running, which a restart stops. Send /restart again to restart anyway."
            ).characters)
    }
}
