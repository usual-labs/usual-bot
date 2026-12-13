#if DEBUG
    import Foundation

    /// The demo's branches: Forge builds the docs-search index on one branch while a helper
    /// writes the fallback's test in a worktree of its own (`session.worktrees`).
    enum DemoBranches {
        static let repo = "/home/hermes/code/docs-site"

        static let forge: [ChatBranch] = [
            ChatBranch(
                path: repo, branch: "feat/search-index", repo: repo,
                workers: [ChatBranch.Worker(subagentID: nil, goal: nil)]),
            ChatBranch(
                path: repo + "/.worktrees/search-fallback", branch: "test/search-fallback", repo: repo,
                workers: [
                    ChatBranch.Worker(subagentID: "demo-fallback", goal: "Write a test for the search fallback")
                ]),
        ]
    }
#endif
