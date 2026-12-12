import Foundation
import Testing

@testable import HermesKit

/// A model can declare the thinking levels it takes (Hermes 1.0's `reasoning_efforts`). The app
/// offers only those, and maps any other level the way Hermes does before sending it.
@MainActor
struct ThinkingLevelTests {
    @Test func aLevelTheModelTakesStaysAsItIs() {
        let allowed: [ReasoningLevel] = [.off, .low, .medium, .high]
        #expect(ReasoningLevel.medium.nearest(in: allowed) == .medium)
        #expect(ReasoningLevel.off.nearest(in: allowed) == .off)
    }

    @Test func aLevelTheModelDoesntTakeDropsToTheNearestWeakerOne() {
        let allowed: [ReasoningLevel] = [.off, .low, .medium, .high]
        #expect(ReasoningLevel.xhigh.nearest(in: allowed) == .high)
        #expect(ReasoningLevel.ultra.nearest(in: allowed) == .high)
        // A model that takes low, high and max: medium goes down to low, never up to high.
        #expect(ReasoningLevel.medium.nearest(in: [.low, .high, .max]) == .low)
        #expect(ReasoningLevel.xhigh.nearest(in: [.low, .high, .max]) == .high)
    }

    @Test func withNothingWeakerTheWeakestLevelIsUsedAndNeverOff() {
        // Off would switch thinking off, so it never stands in for a level.
        #expect(ReasoningLevel.minimal.nearest(in: [.off, .low, .medium, .high]) == .low)
        // A model that always thinks maps Off to its weakest level.
        #expect(ReasoningLevel.off.nearest(in: [.low, .medium, .high]) == .low)
    }

    @Test func withNoDeclaredLevelsEveryLevelStays() {
        for level in ReasoningLevel.allCases {
            #expect(level.nearest(in: []) == level)
            #expect(level.nearest(in: ReasoningLevel.allCases) == level)
        }
    }

    @Test func theCatalogSaysWhichLevelsEachModelTakes() throws {
        let row: JSONValue = [
            "slug": "openrouter", "models": ["x-ai/grok-5", "always/thinks", "odd/names", "plain/model"],
            "capabilities": [
                "x-ai/grok-5": ["reasoning": true, "reasoning_efforts": ["low", "Medium", "high"]],
                "always/thinks": ["reasoning": true, "can_disable_reasoning": false],
                "odd/names": ["reasoning": true, "reasoning_efforts": ["turbo"]],
                "plain/model": ["reasoning": true],
            ],
        ]
        let provider = try #require(ModelProvider(row: row))
        #expect(provider.levels(for: "x-ai/grok-5") == [.off, .low, .medium, .high])
        #expect(provider.levels(for: "always/thinks") == Array(ReasoningLevel.allCases.dropFirst()))
        // A list naming no level Hermes knows, or none at all, keeps the full ladder.
        #expect(provider.levels(for: "odd/names") == ReasoningLevel.allCases)
        #expect(provider.levels(for: "plain/model") == ReasoningLevel.allCases)
        #expect(provider.levels(for: "unlisted") == ReasoningLevel.allCases)
    }

    // MARK: - In a chat

    private func openThread(reasoning: String = "medium") async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume",
            result: [
                "session_id": "live-1", "running": false, "messages": .array([]),
                "info": ["model": "x-ai/grok-5", "provider": "openrouter", "reasoning_effort": .string(reasoning)],
            ])
        try await waitUntilOnMain { thread.isAttached }
        thread.modelProviders = [
            ModelProvider(
                slug: "openrouter", name: "OpenRouter", models: ["x-ai/grok-5"],
                declaredLevels: ["x-ai/grok-5": [.low, .medium, .high]])
        ]
        return (thread, gateway)
    }

    @Test func aSavedLevelTheModelDoesntTakeShowsAsTheNearestOne() async throws {
        let (thread, _) = try await openThread(reasoning: "xhigh")
        let model = try #require(thread.model)
        #expect(model.reasoning == .xhigh)
        #expect(thread.shownReasoning(model) == .high)
        #expect(thread.reasoningLevels(for: model) == [.off, .low, .medium, .high])
    }

    @Test func theChatNeverSendsALevelTheModelRefuses() async throws {
        let (thread, gateway) = try await openThread()
        thread.setReasoning(.ultra)
        #expect(thread.model?.reasoning == .high)
        let params = try await gateway.answer(1, method: "config.set", result: ["value": "high"])
        #expect(params == ["session_id": "live-1", "key": "reasoning", "value": "high"])
    }

    @Test func reasoningCommandSendsTheNearestLevel() async throws {
        let (thread, gateway) = try await openThread()
        thread.send("/reasoning max")
        let params = try await gateway.answer(1, method: "config.set", result: ["key": "reasoning", "value": "high"])
        #expect(params == ["session_id": "live-1", "key": "reasoning", "value": "high"])
        try await waitUntilOnMain { thread.state.items.count == 2 }
        #expect(thread.state.items.last?.content == .notice("Thinking set to high in this chat"))
    }

    @Test func makingTheDefaultSavesTheLevelTheModelTakes() async throws {
        let (thread, gateway) = try await openThread(reasoning: "xhigh")
        async let saved: Void = thread.makeReasoningDefault()
        let params = try await gateway.answer(1, method: "config.set", result: ["value": "high"])
        await saved
        #expect(params["value"] == "high")
        #expect(params["scope"] == "global")
    }
}

@MainActor
struct DemoThinkingTests {
    @Test func theDemoShowsAPickedLevelAsTheModelTakesIt() async throws {
        let model = AppModel.demo()
        let scribe = try #require(model.threads["scribe"])
        let chat = try #require(scribe.model)
        #expect(scribe.reasoningLevels(for: chat) == [.off, .low, .medium, .high])
        #expect(scribe.shownReasoning(chat) == .high)
        scribe.setReasoning(.max)
        #expect(scribe.model?.reasoning == .high)
    }
}
