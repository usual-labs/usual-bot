import HermesKit
import Testing

@testable import UsualUI

struct BranchesBarTests {
    @Test func aRowSaysWhoWorksThere() {
        let chat = ChatBranch.Worker(subagentID: nil, goal: nil)
        let helper = ChatBranch.Worker(subagentID: "sa-1", goal: "Write the test")
        let unnamed = ChatBranch.Worker(subagentID: "sa-2", goal: nil)
        func branch(_ workers: [ChatBranch.Worker]) -> ChatBranch {
            ChatBranch(path: "/srv/a", branch: "main", repo: "/srv/a", workers: workers)
        }
        #expect(BranchesBar.workers(branch([chat])) == "This chat")
        #expect(BranchesBar.workers(branch([helper, unnamed])) == "Write the test, A helper")
        #expect(BranchesBar.workers(branch([])) == "This chat")
        #expect(BranchesBar.summary(3) == "3 branches")
    }
}
