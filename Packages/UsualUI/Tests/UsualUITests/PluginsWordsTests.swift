import HermesKit
import Testing

@testable import UsualUI

struct PluginsWordsTests {
    // MARK: - Statuses

    @Test func theBrowserRowNamesOneOrTwoBotsAndCountsMore() {
        #expect(PluginSummary.browser(plugin: nil, on: [], of: 3) == .checking)
        #expect(PluginSummary.browser(plugin: false, on: [], of: 3) == .needsPlugin)
        #expect(PluginSummary.browser(plugin: true, on: [], of: 3) == .off)
        #expect(PluginSummary.browser(plugin: true, on: ["Juno"], of: 3) == .on("Juno"))
        #expect(PluginSummary.browser(plugin: true, on: ["Juno", "CMO"], of: 9) == .on("Juno, CMO"))
        #expect(PluginSummary.browser(plugin: true, on: ["A", "B", "C"], of: 9) == .on("3 of 9 Bots"))
        #expect(PluginSummary.browser(plugin: true, on: ["A", "B", "C"], of: 3) == .on("All Bots"))
    }

    @Test func theComputerRowWaitsForTheFirstAnswer() {
        #expect(computer(("Ops", nil), ("Forge", nil)) == .checking)
        #expect(computer(("Ops", nil), ("Forge", off)) == .ready("Forge"))
    }

    @Test func aComputerNoBotCanHaveIsNotOnThisGateway() {
        #expect(computer(("Ops", unsupported), ("Forge", unsupported)) == .unsupported)
    }

    @Test func aSupportedComputerWithoutTheDesktopIsNotInstalled() {
        #expect(computer(("Ops", missing), ("Forge", unsupported)) == .notInstalled)
    }

    @Test func anInstalledComputerIsReadyOrOnWithItsBots() {
        #expect(computer(("Ops", off), ("Forge", off)) == .ready(nil))
        #expect(computer(("Ops", off), ("Forge", missing)) == .ready("Ops"))
        #expect(computer(("Ops", on), ("Forge", off)) == .on("Ops"))
        let four = ["A", "B", "C", "D"].map { (name: $0, status: Optional(on)) }
        #expect(PluginSummary.computer(four) == .on("all Bots"))
        #expect(PluginSummary.computer(four + [(name: "E", status: Optional(off))]) == .on("4 of 5 Bots"))
    }

    private func computer(_ bots: (String, DisplayStatus?)...) -> PluginSummary.Computer {
        PluginSummary.computer(bots.map { (name: $0.0, status: $0.1) })
    }

    private let unsupported = DisplayStatus(supported: false, installed: false, running: false)
    private let missing = DisplayStatus(supported: true, installed: false, running: false)
    private let off = DisplayStatus(supported: true, installed: true, running: false)
    private let on = DisplayStatus(supported: true, installed: true, running: true)

    // MARK: - Ask Hermes

    @Test func theBrowserRequestNamesEachProfileAndGivesAGoalNotCommands() {
        let message = PluginRequests.browser(
            on: [BotProfile(name: "Marloes", profile: "marloes"), BotProfile(name: "Juno", profile: "default")],
            off: [BotProfile(name: "Elias", profile: "elias")])
        #expect(message.contains("Marloes (Hermes profile `marloes`) and Juno (Hermes profile `default`)"))
        #expect(message.contains("Turn browsing with my real profile off for Elias (Hermes profile `elias`)"))
        #expect(message.contains("browser.use_real_profile"))
        #expect(message.contains("headless"))
        #expect(message.contains("Ask me first if it needs me, such as closing my browser."))
        #expect(message.contains("Tell me what you changed."))
        #expect(message.contains("sandbox that can't reach this Hermes, stop"))
        #expect(!message.contains("hermes -p"))
        #expect(!message.contains("config set"))
        #expect(!message.contains("Restart Hermes last"))
        #expect(message.hasSuffix(BotRestart.askForIt))
    }

    @Test func theBrowserRequestLeavesOutASideWithNoBots() {
        let on = PluginRequests.browser(on: [BotProfile(name: "Ops", profile: "ops")], off: [])
        #expect(on.contains("Set up Usual Bot's browser view for Ops (Hermes profile `ops`)"))
        #expect(!on.contains("off for"))
        let off = PluginRequests.browser(on: [], off: [BotProfile(name: "Ops", profile: "ops")])
        #expect(!off.contains("Set up Usual Bot's browser view"))
        #expect(off.contains("off for Ops (Hermes profile `ops`)"))
    }

    @Test func thePluginRequestNamesTheRepositoryAndHermessError() {
        let message = PluginRequests.installPlugin(error: "plugins.manage: blocked by policy")
        #expect(message.contains("usual-labs/usual-bot"))
        #expect(message.contains("Integrations/usual-bot"))
        #expect(message.contains("every Bot"))
        #expect(message.contains("check that it loaded"))
        #expect(message.contains("Hermes's installer said: plugins.manage: blocked by policy"))
        #expect(!PluginRequests.installPlugin(error: nil).contains("installer said"))
        #expect(!message.contains("git clone"))
        #expect(message.hasSuffix(BotRestart.askForIt))
    }

    @Test func theComputerRequestAsksToInstallAndCheck() {
        #expect(PluginRequests.computer.contains("Linux desktop"))
        #expect(PluginRequests.computer.contains("check"))
        #expect(PluginRequests.computer.contains("sandbox"))
    }
}
