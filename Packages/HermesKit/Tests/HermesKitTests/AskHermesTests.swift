import Foundation
import Testing

@testable import HermesKit

@MainActor
struct AskHermesTests {
    @Test func everyMessageEndsWithThePlanApprovalAndKeys() {
        let message = AskHermes.message("  Connect Telegram.\n", secretTool: true)
        #expect(message.hasPrefix("Connect Telegram.\n\n"))
        #expect(message.hasSuffix(AskHermes.care(secretTool: true)))
        #expect(message.contains("request_secret"))
        #expect(AskHermes.message(" ", secretTool: true) == AskHermes.care(secretTool: true))
    }

    @Test func withoutThePluginNoMessageNamesItsTool() {
        for topic in AskHermesTopic.allCases {
            let message = AskHermes.message(topic.request, secretTool: false)
            #expect(!message.contains("request_secret"))
            #expect(message.contains("never") || message.contains("Don't"))
        }
    }

    @Test func everyTopicHasACommand() {
        for topic in AskHermesTopic.allCases { #expect(topic.command.hasPrefix("hermes ")) }
    }

    @Test func onlyALocalTerminalCanChangeHermes() throws {
        #expect(try #require(TerminalBackend(info: ["terminal_backend": "local"])).isLocal)
        let docker = try #require(TerminalBackend(info: ["terminal_backend": "Docker"]))
        #expect(docker.name == "docker")
        #expect(!docker.isLocal)
        #expect(!TerminalBackend(name: "managed_modal").isLocal)
        // Older gateways don't say.
        #expect(TerminalBackend(info: ["model": "x"]) == nil)
        #expect(TerminalBackend(info: ["terminal_backend": " "]) == nil)
    }

    @Test func aCallersRequestOpensTheSheetOnItsMessage() throws {
        let model = AppModel.demo()
        model.askHermes()
        #expect(model.askHermesRequest?.message == nil)
        model.askHermes("Connect Telegram.", command: "hermes gateway setup")
        let request = try #require(model.askHermesRequest)
        #expect(request.message == AskHermes.message("Connect Telegram.", secretTool: model.hasSecretTool))
        #expect(request.command == "hermes gateway setup")
    }

    @Test func theWorkDemoHasNoMainBotAndHomeHasHermes() {
        let model = AppModel.demo()
        #expect(model.mainBotState == .missing)
        model.showHomeDemo(now: .now)
        guard case .ready(let bot) = model.mainBotState else {
            Issue.record("Home's main Bot isn't ready: \(model.mainBotState)")
            return
        }
        #expect(bot.id == "default")
        #expect(model.mainBotTerminal?.isLocal == true)
        #expect(model.hasSecretTool)
    }

    @Test func aHiddenOrPausedMainBotIsSaidSo() async throws {
        let model = AppModel.demo()
        model.showHomeDemo(now: .now)
        let bot = try #require(model.contacts.first(where: { $0.isMainBot }))
        try await model.hideBot(bot)
        #expect(model.mainBotState == .hidden(bot))
        try await model.showBot(bot)
        let index = try #require(model.contacts.firstIndex(where: { $0.isMainBot }))
        model.contacts[index].pausedSince = .now
        #expect(model.mainBotState == .paused(model.contacts[index]))
    }

    @Test func theDemosMainBotWalksThroughConnectingEmail() async throws {
        let model = AppModel.demo()
        model.showHomeDemo(now: .now)
        try await model.sendAskHermes(model.askHermesMessage(.email))
        #expect(model.requestedContactID == "default")
        let thread = model.thread(for: try #require(model.contacts.first(where: { $0.isMainBot })))
        // It looks first: its plan comes after, too late to wait for here.
        try await waitUntilOnMain {
            thread.state.items.contains {
                if case .activity(let steps) = $0.content {
                    return steps.contains { $0.context == "hermes connectors list" }
                }
                return false
            }
        }
    }
}
