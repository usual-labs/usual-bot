import Foundation

/// Pausing a Bot stops what it's doing in its chat (`AppModel.pauseBot(_:)`).
extension ChatThread {
    /// Stops the goal, the reply, the helpers still running and the background commands, as far
    /// as the gateway lets the app. Each is asked once; what Hermes refuses keeps going and the
    /// chat shows it as it would anyway.
    func stopForPause() async {
        // Stop Goal holds the queue and stops the reply too. Without a goal, Stop does.
        if goal?.status == .active {
            stopGoal()
        } else if state.isRunning {
            stop()
        }
        // Helpers that outlive their turn run on after the reply stops. One Hermes gave no ID for
        // can't be stopped alone (`stopHelper` skips it) and ends with its turn.
        for helper in state.live.helpers where helper.isRunning { stopHelper(helper.id) }
        if isDemo {
            for process in runningProcesses { stopProcess(process.id) }
            return
        }
        guard !runningProcesses.isEmpty, let sessionID, let channel = channel() else { return }
        // `process.stop` stops the session's own commands only on the Webapp. The legacy dashboard
        // gateway has no session to scope it to and stops every command it holds, every Bot's.
        guard await channel.dialect == .canonical else {
            for process in runningProcesses { stopProcess(process.id) }
            return
        }
        do {
            // Every command this chat started, in one call; one at a time where it's refused.
            _ = try await channel.call("process.stop", params: ["session_id": .string(sessionID)])
            checkProcesses()
        } catch {
            for process in runningProcesses { stopProcess(process.id) }
        }
    }
}
