import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct RoomPanelTests {
    private let gatewayDefault = PlanLimitOverview.BotPlan(
        provider: ModelProvider(slug: "ai-gateway", name: "AI Gateway", models: ["openai/gpt-6-luna"]),
        model: "openai/gpt-6-luna")

    @Test func aMembersModelIsItsProfilesOwn() {
        let details = AgentDetails(profile: "hermes", model: "x-ai/grok-5", provider: "openrouter")
        #expect(RoomPanel.modelLine(details: details, running: nil) == "Grok 5 · openrouter")
        #expect(RoomPanel.modelLine(details: details, running: gatewayDefault) == "Grok 5 · openrouter")
    }

    /// A Bot made with the gateway's default model has none in its profile, and runs on that one.
    @Test func aMemberWithNoModelOfItsOwnShowsTheGatewaysDefault() {
        let details = AgentDetails(profile: "ux-test-bot")
        #expect(RoomPanel.modelLine(details: details, running: gatewayDefault) == "GPT-6 Luna · ai-gateway")
        // Before Hermes has said which, or where it can't.
        #expect(RoomPanel.modelLine(details: details, running: nil) == "The gateway's default model")
    }
}
