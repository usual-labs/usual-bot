import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct PlanLimitNoticeTests {
    private let now = Date(timeIntervalSince1970: 1_795_000_000)

    private func warning(_ percent: Double, resetsIn seconds: TimeInterval?) throws -> PlanLimitWarning {
        let provider = ModelProvider(
            slug: "anthropic", name: "Anthropic", models: ["claude-sonnet-5-5"],
            limits: [
                PlanLimit(label: "Current week", usedPercent: percent, resetsAt: seconds.map { now + $0 })
            ])
        return try #require(PlanLimitWarning(provider: provider, model: "claude-sonnet-5-5"))
    }

    /// The warning reads the same with Switch Model beside it or without.
    @Test(arguments: [true, false])
    func aChatSaysHowMuchIsUsedAndWhenItResets(switchable: Bool) throws {
        let text = try warning(91.7, resetsIn: 3 * 86_400).chatText(
            agentName: "Forge", switchable: switchable, now: now)
        #expect(text.hasPrefix("You've used 91% of Anthropic's weekly limit. It resets "))
        #expect(!text.contains("switch"))
        // Never "100%" while some is left.
        #expect(
            try warning(99.9, resetsIn: nil).chatText(agentName: "Forge", switchable: switchable, now: now)
                == "You've used 99% of Anthropic's weekly limit.")
    }

    /// Switch Model beside it says what to do, so the text doesn't.
    @Test func aUsedUpLimitBesideSwitchModelSaysWhatHappened() throws {
        #expect(
            try warning(100, resetsIn: nil).chatText(agentName: "Forge", switchable: true, now: now)
                == "Anthropic's weekly limit is used up.")
        let text = try warning(100, resetsIn: 3 * 86_400).chatText(agentName: "Forge", switchable: true, now: now)
        #expect(text.hasPrefix("Anthropic's weekly limit is used up. Forge can reply again "))
        #expect(text.hasSuffix("."))
        #expect(!text.contains("switch"))
    }

    /// With nothing to press, the words say what to do.
    @Test func aUsedUpLimitWithoutSwitchModelSaysWhatToDo() throws {
        #expect(
            try warning(100, resetsIn: nil).chatText(agentName: "Forge", switchable: false, now: now)
                == "Anthropic's weekly limit is used up. Switch Forge to another model.")
        let text = try warning(100, resetsIn: 600).chatText(agentName: "Forge", switchable: false, now: now)
        #expect(text.contains("Forge can reply again at "))
        #expect(text.hasSuffix(". Or switch its model."))
    }

    /// A fallback model answering the reply running: the Bot is replying, so no reset time.
    @Test func aUsedUpLimitWhileAFallbackRepliesSaysSo() throws {
        let used = try warning(100, resetsIn: 3 * 86_400)
        #expect(
            used.chatText(agentName: "Forge", switchable: true, onFallback: true, now: now)
                == "Anthropic's weekly limit is used up. Forge is replying on a fallback model.")
        #expect(
            used.chatText(agentName: "Forge", switchable: false, onFallback: true, now: now)
                == "Anthropic's weekly limit is used up. Forge is replying on a fallback model. Or switch its model.")
        // The warnings before it's used up don't change.
        let near = try warning(91.7, resetsIn: nil)
        #expect(
            near.chatText(agentName: "Forge", switchable: true, onFallback: true, now: now)
                == near.chatText(agentName: "Forge", switchable: true, now: now))
    }

    /// Switch Model shows in a chat that has a model and a gateway to switch it on; the failure
    /// card's goes by the same rule.
    @MainActor @Test func switchModelNeedsAModelAndTheGateway() {
        let thread = ChatThread.sample("forge", state: ThreadState(history: [], running: false))
        thread.model = ChatModel(name: "claude-sonnet-5-5", provider: "anthropic")
        #expect(thread.modelSwitchUnavailable == nil)
        // A reply running doesn't stop it: the switch takes over from the next message.
        thread.state = ThreadState(history: [], running: true)
        #expect(thread.modelSwitchUnavailable == nil)

        thread.model = nil
        #expect(thread.modelSwitchUnavailable == "Hermes hasn't said which model this chat uses yet.")

        let offline = ChatThread(contactID: "forge") { nil }
        offline.model = ChatModel(name: "claude-sonnet-5-5", provider: "anthropic")
        #expect(offline.modelSwitchUnavailable == "Not connected to the gateway. Try again once it's back.")
    }

    @Test func aRoomNamesTheMembersItStops() throws {
        #expect(
            try warning(100, resetsIn: nil).roomText(members: ["Forge", "Atlas"], now: now)
                == "Anthropic's weekly limit is used up, so Forge and Atlas can't reply.")
        #expect(
            try warning(92, resetsIn: nil).roomText(members: ["Forge", "Atlas"], now: now)
                == "You've used 92% of Anthropic's weekly limit, which Forge and Atlas run on.")
        #expect(
            try warning(92, resetsIn: nil).roomText(members: ["Forge"], now: now)
                == "You've used 92% of Anthropic's weekly limit, which Forge runs on.")
    }

    @Test func dismissingKeepsOnlyRecentKeys() {
        var list = ""
        for index in 0..<25 { list = PlanLimitNotice.adding("k\(index)", to: list) }
        let keys = list.split(separator: "\n")
        #expect(keys.count == 20)
        #expect(keys.last == "k24")
    }
}
