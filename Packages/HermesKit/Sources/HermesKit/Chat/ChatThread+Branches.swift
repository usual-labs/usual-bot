import Foundation

/// A git checkout this chat or one of its helpers works in, as Hermes 1.0's `session.worktrees`
/// lists it. The folder is on the Hermes machine, so the app can name it but not open it.
public struct ChatBranch: Identifiable, Equatable, Sendable {
    /// Who works there: the chat itself (`subagentID` nil), or a helper and what it was asked.
    public struct Worker: Equatable, Sendable {
        public let subagentID: String?
        public let goal: String?

        public init(subagentID: String?, goal: String?) {
            self.subagentID = subagentID
            self.goal = goal
        }

        public var isChat: Bool { subagentID == nil }
    }

    /// The checkout's folder on the Hermes machine.
    public let path: String
    /// `nil` when the checkout is detached.
    public let branch: String?
    /// The main checkout this one belongs to.
    public let repo: String
    public let workers: [Worker]

    public var id: String { path }

    public init(path: String, branch: String?, repo: String, workers: [Worker]) {
        self.path = path
        self.branch = branch
        self.repo = repo
        self.workers = workers
    }

    /// The repo's folder name, which is how people know it.
    public var repoName: String {
        let name = (repo.isEmpty ? path : repo).split(whereSeparator: { $0 == "/" || $0 == "\\" }).last
        return name.map(String.init) ?? repo
    }

    /// Hermes lists one row per folder and lane; a folder shows once, with everyone who worked
    /// there, in the order Hermes first saw them.
    static func rows(_ value: JSONValue?) -> [ChatBranch] {
        guard case .array(let rows) = value else { return [] }
        var order: [String] = []
        var byPath: [String: ChatBranch] = [:]
        for row in rows {
            guard let raw = row["path"]?.stringValue?.nonBlank else { continue }
            let path = trimmed(raw)
            let worker = Worker(
                subagentID: row["subagent_id"]?.stringValue?.nonBlank, goal: row["goal"]?.stringValue?.nonBlank)
            let known = byPath[path]
            if known == nil { order.append(path) }
            var workers = known?.workers ?? []
            if !workers.contains(where: { $0.subagentID == worker.subagentID }) { workers.append(worker) }
            byPath[path] = ChatBranch(
                path: path, branch: row["branch"]?.stringValue?.nonBlank ?? known?.branch,
                repo: row["repo"]?.stringValue?.nonBlank.map(trimmed) ?? known?.repo ?? path, workers: workers)
        }
        return order.compactMap { byPath[$0] }
    }

    private static func trimmed(_ path: String) -> String {
        var path = path
        while path.count > 1, path.hasSuffix("/") || path.hasSuffix("\\") { path.removeLast() }
        return path
    }
}

/// Which branches a chat works in. Hermes says nothing when a helper moves into a new checkout,
/// so the list is read when the chat attaches, when a helper starts or finishes, and when a reply
/// ends: never on every frame. Several of those at once make one read. Hermes 0.23 doesn't have
/// `session.worktrees`, and the list then stays empty.
extension ChatThread {
    /// How long a read waits for more of the same: a fan-out starts its helpers together.
    static let branchCheckDelay: Duration = .milliseconds(400)

    /// Shown once a chat works in more than one checkout. One is the folder the chat is in.
    public var showsBranches: Bool { branches.count > 1 }

    func checkBranches() {
        guard !branchesUnsupported, let sessionID, channel() != nil else { return }
        branchCheck?.cancel()
        branchCheck = Task { [weak self] in
            try? await Task.sleep(for: Self.branchCheckDelay)
            guard !Task.isCancelled, let channel = self?.channel() else { return }
            do {
                let result = try await channel.call("session.worktrees", params: ["session_id": .string(sessionID)])
                guard let self, !Task.isCancelled, self.sessionID == sessionID else { return }
                let rows = ChatBranch.rows(result["worktrees"])
                if rows != self.branches { self.branches = rows }
            } catch GatewayError.rpc(let code, _) where code == -32601 {
                self?.branchesUnsupported = true
                self?.branches = []
            } catch {
                // Anything else leaves what the chat knew: the next reply asks again.
            }
        }
    }

    /// Attaching asks again, even after a refusal: Hermes may have been updated meanwhile.
    func checkBranchesOnAttach() {
        branchesUnsupported = false
        checkBranches()
    }

    /// A helper starting or finishing may have moved into a checkout of its own, and a reply's
    /// end may have left one.
    func noteBranchEvent(_ type: String) {
        if type == "subagent.start" || type == "subagent.complete" || type == "message.complete" {
            checkBranches()
        }
    }
}
