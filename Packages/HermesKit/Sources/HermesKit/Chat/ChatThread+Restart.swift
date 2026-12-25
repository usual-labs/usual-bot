import Foundation

/// What `/restart` needs from the app: how many replies and routines are running, and the same
/// restart as Settings' Restart (`GatewayCheckup.restartToFinish`).
struct HermesRestarter {
    enum Outcome: Equatable {
        case restarted
        /// One is under way already, from this chat or elsewhere.
        case alreadyRestarting
        /// This Hermes has no restart route.
        case cantFromHere
        case failed(String)
    }

    let runningWork: @MainActor () async -> Int?
    let restart: @MainActor () async -> Outcome
    /// A restart is under way, from any chat or Settings.
    var isRestarting: @MainActor () -> Bool = { false }
}

/// `/restart` in a chat. Hermes runs it only in a messaging app's chat (`gateway_only`): from Usual
/// Bot's, Hermes would hand it to the Bot as words, or refuse it. A Bot can't restart the Hermes it
/// runs on either, so the messages drafted for a Bot ask you to send it (`BotRestart`), and Usual Bot
/// runs it itself. Hermes's own drains running replies first; this one stops them, so when any are
/// running it says so and waits for `/restart` again.
///
/// Only typed in a chat's message box (`sendFromBox`), and only alone: `send` itself, which shared
/// text, Shortcuts, push-to-talk, calls, the quick panel and Bots' widget pages go through, sends it
/// as words like any other message.
extension ChatThread {
    public nonisolated static func isRestart(_ text: String) -> Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines) == "/restart"
    }

    /// What you send from a chat's message box: `/restart` alone restarts Hermes, everything else
    /// goes as `send`. Not only once the chat's session is open: the restart doesn't use it, and
    /// `send` would hold it for later and then hand it to Hermes, which refuses it.
    public func sendFromBox(_ text: String) {
        guard Self.isRestart(text), restarter != nil else { return send(text) }
        dropOpening(why: "restart")
        noteSent()
        runRestart("/restart")
    }

    /// How long a second `/restart` counts as the answer to the first's warning. Any other message
    /// sent here ends it sooner (`send`).
    static let restartArmedFor: TimeInterval = 120

    func runRestart(_ text: String) {
        guard let restarter else { return }
        // Not your message, nor the chat's preview: nothing went to the Bot. Hermes's other commands
        // show as yours, since Hermes ran them in the chat.
        state.addNotice(String(localized: "You asked Hermes to restart."))
        if restarter.isRestarting() {
            state.addNotice(String(localized: "Already restarting."))
            return
        }
        Task {
            let armed = restartArmedAt.map { now().timeIntervalSince($0) < Self.restartArmedFor } ?? false
            restartArmedAt = nil
            if !armed {
                let running = await restarter.runningWork()
                if running != 0 {
                    restartArmedAt = now()
                    state.addNotice(Self.restartWarning(running: running))
                    return
                }
            }
            state.addNotice(String(localized: "Restarting Hermes. Your chats reconnect when it's back."))
            switch await restarter.restart() {
            case .restarted: state.addNotice(String(localized: "Hermes restarted."))
            case .alreadyRestarting: state.addNotice(String(localized: "Already restarting."))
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
