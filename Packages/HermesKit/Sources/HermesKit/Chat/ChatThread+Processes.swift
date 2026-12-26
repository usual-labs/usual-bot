import Foundation

/// A background process the agent started from this chat that is still running, as `process.list`
/// last said: what it runs, since when, and the end of what it printed.
public struct BackgroundProcess: Identifiable, Equatable, Sendable {
    public let id: String
    public let command: String
    public let startedAt: Date
    public let output: String

    /// Enough of the output to show its last lines. The Webapp sends up to 32k characters.
    static let outputKept = 2000

    public init(id: String, command: String, startedAt: Date, output: String = "") {
        self.id = id
        self.command = command
        self.startedAt = startedAt
        self.output = output
    }

    /// The command's first line, which is what a line about it names.
    public var title: String {
        command.split(separator: "\n").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    }

    /// The Simple view's line for any number of them: no command, which reads as code. Not
    /// "Working", which is a running reply's (the owner's words, December 2026).
    public static var plainSummary: String { String(localized: "Running in background") }

    /// What's running, in a line: the command when there's one, how many otherwise.
    public static func summary(_ processes: [BackgroundProcess]) -> String? {
        switch processes.count {
        case 0: nil
        case 1:
            processes[0].title.isEmpty
                ? String(localized: "A command running in background")
                : String(localized: "Running \(processes[0].title)")
        default: String(localized: "\(processes.count) commands running in background")
        }
    }
}

/// Background processes the agent started from this chat (a terminal command run in the
/// background, such as one watching a pull request) keep it working after its reply ends. Hermes
/// lists a live session's own with `process.list`; nothing announces one starting or ending, so the
/// list is read when the chat attaches and after each reply, and again while any still run.
extension ChatThread {
    static let processCheckInterval: Duration = .seconds(20)

    func checkProcesses() {
        processCheck?.cancel()
        guard let sessionID, let channel = channel() else { return }
        processCheck = Task { [weak self] in
            // A gateway without the call refuses it; nothing then counts as running.
            guard let result = try? await channel.call("process.list", params: ["session_id": .string(sessionID)])
            else { return }
            guard let self, !Task.isCancelled, self.sessionID == sessionID else { return }
            self.adoptProcesses(result["processes"])
            guard !self.runningProcesses.isEmpty else { return }
            try? await Task.sleep(for: Self.processCheckInterval)
            guard !Task.isCancelled else { return }
            self.checkProcesses()
        }
    }

    func adoptProcesses(_ processes: JSONValue?, now: Date = .now) {
        guard case .array(let rows) = processes else { return runningProcesses = [] }
        let known = Dictionary(runningProcesses.map { ($0.id, $0.startedAt) }, uniquingKeysWith: { first, _ in first })
        let running = rows.filter { $0["status"]?.stringValue == "running" }.compactMap { row -> BackgroundProcess? in
            guard let id = row["session_id"]?.stringValue else { return nil }
            // The Webapp says when it started; the legacy gateway only how long ago, which would
            // move the start a second each read, so a process already known keeps its start.
            let started =
                row["started_epoch"]?.numberValue.map(Date.init(timeIntervalSince1970:))
                ?? known[id]
                ?? row["uptime_seconds"]?.numberValue.map { now.addingTimeInterval(-$0) }
                ?? now
            let output = (row["output_tail"] ?? row["output_preview"])?.stringValue ?? ""
            return BackgroundProcess(
                id: id, command: row["command"]?.stringValue ?? "", startedAt: started,
                output: String(output.suffix(BackgroundProcess.outputKept)))
        }
        if running != runningProcesses { runningProcesses = running }
    }

    /// Stops one of this chat's background processes. Hermes then tells the agent it was
    /// terminated, as it does for any process that ends, so the Bot knows and the chat gets the
    /// line saying it stopped.
    public func stopProcess(_ id: String) {
        guard !stoppingProcesses.contains(id), let process = runningProcesses.first(where: { $0.id == id }) else {
            return
        }
        if isDemo {
            runningProcesses.removeAll { $0.id == id }
            state.addNotice(
                simple: String(localized: "You stopped the background task"),
                advanced: String(localized: "You stopped \(process.title)"))
            return
        }
        guard let sessionID, let channel = channel() else { return }
        stoppingProcesses.insert(id)
        Task {
            defer { stoppingProcesses.remove(id) }
            do {
                _ = try await channel.call(
                    "process.kill", params: ["session_id": .string(sessionID), "process_id": .string(id)])
            } catch {
                let reason = AppModel.describe(error)
                state.addNotice(
                    simple: String(localized: "Couldn't stop the background task: \(reason)"),
                    advanced: String(localized: "Couldn't stop \(process.title): \(reason)"))
            }
            checkProcesses()
        }
    }
}

private extension JSONValue {
    var numberValue: Double? {
        if case .number(let value) = self { return value }
        return nil
    }
}
