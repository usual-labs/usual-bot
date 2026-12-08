import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct ApprovalKeysTests {
    private func approval(_ choices: [ApprovalPrompt.Choice]) -> ApprovalPrompt {
        ApprovalPrompt(id: "a1", sessionID: "s", command: "rm -rf build", description: "", choices: choices)
    }

    @Test func keysAreSafestFirstAndOnlyPickWhatIsOffered() {
        var picked: [ApprovalPrompt.Choice] = []
        let keys = ApprovalKeys(approval([.once, .session, .always])) { picked.append($0) }
        #expect(keys?.pick("1") == true)
        #expect(keys?.pick("2") == true)
        #expect(keys?.pick("4") == true)
        #expect(picked == [.once, .deny, .always])

        let narrow = ApprovalKeys(approval([.once])) { picked.append($0) }
        #expect(narrow?.pick("3") == false)
        #expect(narrow?.pick("9") == false)
    }

    @Test func returnAllowsOnceOnlyWhereOffered() {
        var picked: [ApprovalPrompt.Choice] = []
        #expect(ApprovalKeys(approval([.once])) { picked.append($0) }?.pickDefault() == true)
        #expect(ApprovalKeys(approval([.session])) { picked.append($0) }?.pickDefault() == false)
        #expect(picked == [.once])
        #expect(ApprovalKeys(nil) { _ in } == nil)
    }
}
