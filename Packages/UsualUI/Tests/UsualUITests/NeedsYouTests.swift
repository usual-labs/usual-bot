import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct NeedsYouTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private static let restart =
        "You can't restart Hermes yourself: when you've finished, ask me to send /restart here."

    // MARK: - Which rows, in which order, and the count

    @Test func theDemoListsTheBotsMissingThePlugin() {
        let model = AppModel.demo(now: now)
        #expect(NeedsYou.items(in: model).contains { $0.id == "plugin-missing" })
    }

    @Test func everythingWorthDoingIsListedInItsOrderAndCounted() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.items(in: model) == [
                .worthDoing(.pluginMissing(profiles: ["atlas", "ops"])),
                .worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6")),
                .worthDoing(.configProblems(count: 1)),
                .worthDoing(.pluginUpdates(count: 1)),
            ])
        #expect(NeedsYou.count(in: model) == 4)
    }

    @Test func nothingWorthDoingListsNothingAndCountsZero() {
        let model = AppModel.demo(now: now)
        model.showDemoNeeds(.none)
        #expect(NeedsYou.items(in: model).isEmpty)
        #expect(NeedsYou.count(in: model) == 0)
    }

    @Test func oneThingCountsOne() {
        let model = AppModel.demo(now: now)
        model.showDemoNeeds(.one)
        #expect(NeedsYou.items(in: model) == [.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))])
        #expect(NeedsYou.count(in: model) == 1)
    }

    @Test func offlineNothingCanBeCheckedSoTheCountIsZero() {
        let model = AppModel.demo(now: now)
        model.showDemoLinkDown(hasNetwork: true)
        #expect(NeedsYou.items(in: model).isEmpty)
        #expect(NeedsYou.count(in: model) == 0)
    }

    @Test func theBrowserIsOfferedOnlyWhenABotHasThePluginAndNoneBrowses() {
        #expect(NeedsYou.browserIsOff(hasPlugin: [true, nil], isOn: [false, false]))
        #expect(!NeedsYou.browserIsOff(hasPlugin: [true, true], isOn: [false, true]))
        // Nobody has answered, or Hermes has no plugin: the Plugins sheet says so instead.
        #expect(!NeedsYou.browserIsOff(hasPlugin: [nil, nil], isOn: [false, false]))
        #expect(!NeedsYou.browserIsOff(hasPlugin: [false], isOn: [false]))
        // Every demo Bot that browses has it on, so the demo offers no Set Up row.
        #expect(!NeedsYou.items(in: AppModel.demo(now: now)).contains(.browser))
    }

    @Test func setUpRowsComeAfterWhatIsWorthDoingAndAreNotCounted() {
        #expect(NeedsYouItem.browser.isSetUp)
        #expect(NeedsYouItem.worthDoing(.usualPluginUpdate(version: "0.22.0")).isSetUp)
        #expect(!NeedsYouItem.worthDoing(.thisMacOnly).isSetUp)
        #expect(!NeedsYouItem.worthDoing(.pluginMissing(profiles: ["ops"])).isSetUp)
    }

    @Test func theQuietUpdateComesAfterTheSeparatorAndIsNotCounted() {
        let model = AppModel.demo(now: now)
        model.showDemoNeeds(.one)
        model.showDemoPlugin(.update)
        let items = NeedsYou.items(in: model)
        #expect(items.first == .worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6")))
        #expect(items.contains(.worthDoing(.usualPluginUpdate(version: UsualPlugin.version))))
        #expect(items.first { $0.isSetUp } == .worthDoing(.usualPluginUpdate(version: UsualPlugin.version)))
        #expect(NeedsYou.count(in: model) == 1)
        #expect(model.worthDoingCount == 1)
    }

    @Test func missingBrokenAndRestartEachCountAndHealthyDoesNot() {
        let model = AppModel.demo(now: now)
        model.showDemoPlugin(.missingOne)
        #expect(NeedsYou.count(in: model) == 4)
        model.showDemoPlugin(.broken)
        #expect(model.worthDoing.first == .pluginBroken(profiles: ["default"]))
        model.showDemoPlugin(.restart)
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
        model.showDemoPlugin(.healthy)
        #expect(!model.worthDoing.contains { if case .pluginMissing = $0 { true } else { false } })
        #expect(!model.worthDoing.contains { if case .pluginBroken = $0 { true } else { false } })
    }

    // MARK: - Words

    @Test func missingBrokenRestartAndUpdateUseTheApprovedTitles() {
        let names = ["atlas": "Atlas", "ops": "Ops", "forge": "Forge", "scribe": "Scribe", "tutor": "Tutor"]
        let bot: (String) -> String = { names[$0] ?? $0 }
        #expect(NeedsYou.title(.pluginMissing(profiles: ["ops"]), bot: bot) == "No plugin in Ops")
        #expect(NeedsYou.title(.pluginMissing(profiles: ["atlas", "ops"]), bot: bot) == "No plugin in 2 Bots")
        #expect(
            NeedsYou.title(.pluginMissing(profiles: ["atlas", "ops", "forge", "scribe", "tutor"]), bot: bot)
                == "No plugin in 5 Bots")
        #expect(NeedsYou.title(.pluginMissing(profiles: ["default"]), bot: bot) == "No Usual Bot plugin")
        #expect(
            NeedsYou.title(.pluginMissing(profiles: ["default", "ops"]), bot: bot) == "No Usual Bot plugin")
        #expect(NeedsYou.title(.pluginBroken(profiles: ["default"]), bot: { _ in "Hermes" }) == "Plugin broken")
        #expect(NeedsYou.title(.pluginBroken(profiles: ["atlas", "ops"]), bot: bot) == "Plugin broken")
        #expect(NeedsYou.title(.pluginRestart(notificationsAway: false), bot: bot) == "Restart to finish")
        #expect(
            NeedsYou.title(.pluginRestart(notificationsAway: true), bot: bot) == "Notifications think you're away")
        #expect(NeedsYou.title(.usualPluginUpdate(version: "0.22.0"), bot: bot) == "Usual Bot plugin")
    }

    @Test func theTooltipAndVoiceOverNameEveryBot() {
        let names = ["atlas": "Atlas", "ops": "Ops", "forge": "Forge"]
        let bot: (String) -> String = { names[$0] ?? $0 }
        #expect(NeedsYou.names(["atlas", "ops"], bot: bot) == "Atlas and Ops")
        #expect(NeedsYou.names(["atlas", "ops", "forge"], bot: bot) == "Atlas, Ops and Forge")
        #expect(NeedsYou.names(["ops-east"], bot: { $0 == "ops-east" ? "Ops East" : $0 }) == "Ops East")
        #expect(
            NeedsYou.accessibilityTitle(.pluginMissing(profiles: ["atlas", "ops"]), bot: bot)
                == "No plugin in 2 Bots: Atlas and Ops")
        #expect(NeedsYou.and(["Atlas"]) == "Atlas")
        #expect(NeedsYou.and(["Atlas", "Ops"]) == "Atlas and Ops")
        #expect(NeedsYou.and(["Atlas", "Ops", "Forge"]) == "Atlas, Ops and Forge")
    }

    // MARK: - Each row's message

    @Test func hermesUpdateAsksBeforeTheRestartAndChecksAfter() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.message(.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6")), in: model)
                == "Update Hermes to the newest version, 0.23.7. Before you restart it, tell me what will stop and for how long, and wait for my OK. After the restart, check which version is running and tell me."
        )
        #expect(
            NeedsYou.message(.worthDoing(.hermesUpdate(version: nil, current: nil)), in: model)
                == "Update Hermes to the newest version. Before you restart it, tell me what will stop and for how long, and wait for my OK. After the restart, check which version is running and tell me."
        )
    }

    /// A Bot can't restart the Hermes it runs on, so each message about a plugin ends by asking you
    /// to send /restart.
    @Test func thePluginGoesOnTheMainBotWhichTheOthersShare() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.message(.worthDoing(.pluginMissing(profiles: ["default"])), in: model)
                == "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        #expect(
            NeedsYou.message(.worthDoing(.usualPluginUpdate(version: UsualPlugin.version)), in: model)
                == "Update the Usual Bot plugin to its newest version on the main Bot (Hermes profile `default`), which the other Bots share. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        #expect(BotRestart.askForIt == Self.restart)
    }

    @Test func missingInOtherBotsNamesEachAndAsksToInstallThereToo() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.message(.worthDoing(.pluginMissing(profiles: ["ops"])), in: model)
                == "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share, and on Ops (Hermes profile `ops`), which doesn't have it. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        #expect(
            NeedsYou.message(.worthDoing(.pluginMissing(profiles: ["atlas", "ops"])), in: model)
                == "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share, and on Atlas (Hermes profile `atlas`) and Ops (Hermes profile `ops`), which don't have it. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        let home = AppModel.demo(now: now)
        home.showDemoHome()
        guard case .pluginMissing(let profiles) = home.worthDoing.first else {
            Issue.record("Home's demo should name missing Bots on Home")
            return
        }
        let shown = NeedsYou.names(profiles, bot: { home.botName(profile: $0) })
        #expect(shown == NeedsYou.and(profiles.map { home.botName(profile: $0) }))
        for profile in profiles {
            #expect(shown.contains(home.botName(profile: profile)))
            #expect(!shown.contains(profile) || home.botName(profile: profile) == profile)
            let named = "\(home.botName(profile: profile)) (Hermes profile `\(profile)`)"
            let draft = NeedsYou.message(.worthDoing(.pluginMissing(profiles: profiles)), in: home)
            #expect(draft?.contains(named) == true)
        }
        #expect(
            NeedsYou.message(.worthDoing(.pluginBroken(profiles: ["default"])), in: model)
                == "The Usual Bot plugin is installed on the main Bot (Hermes profile `default`) but doesn't work: its settings page answers with an error. Find out why and fix it. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
    }

    @Test func aRestartOwedIsTheAppsToDoAndDraftsNothing() {
        let model = AppModel.demo(now: now)
        #expect(NeedsYou.message(.worthDoing(.pluginRestart(notificationsAway: true)), in: model) == nil)
        #expect(!NeedsYou.draft(.worthDoing(.pluginRestart(notificationsAway: false)), in: model))
    }

    @Test func pluginUpdatesNameEachPluginAndBot() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.message(.worthDoing(.pluginUpdates(count: 1)), in: model)
                == "Update these plugins: github-review in Forge. " + Self.restart)
        let rows = [
            PluginUpdateRow(profile: "ops", check: PluginCheck(name: "pager", updateAvailable: true)),
            PluginUpdateRow(profile: "forge", check: PluginCheck(name: "lint", updateAvailable: true)),
            PluginUpdateRow(profile: "ops", check: PluginCheck(name: "old", needsFixing: "Its address moved.")),
        ]
        let names = ["ops": "Ops", "forge": "Forge"]
        #expect(
            NeedsYou.pluginUpdates(rows, bot: { names[$0] ?? $0 })
                == "Update these plugins: pager in Ops and lint in Forge. Hermes won't update old in Ops until it's fixed: Its address moved. Fix it first. "
                + Self.restart)
    }

    @Test func configProblemsAskForAListAndWaitForMyOK() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.message(.worthDoing(.configProblems(count: 1)), in: model)
                == "Hermes ignores parts of the config of Ops (Hermes profile `ops`). List each problem and how you'd fix it, and wait for my OK before you change anything."
        )
    }

    @Test func setUpRowsEndWithAskHermesCareAndThisMacOnlyHasNoMessage() throws {
        let model = AppModel.demo(now: now)
        let browser = try #require(NeedsYou.message(.browser, in: model))
        #expect(browser.hasPrefix("Set up Usual Bot's browser view for Main Bot (Hermes profile `default`)"))
        #expect(browser.hasSuffix(AskHermes.care(secretTool: model.hasSecretTool)))
        #expect(NeedsYou.message(.worthDoing(.thisMacOnly), in: model) == nil)
    }

    // MARK: - A press drafts, never sends

    @Test func aPressPutsTheMessageAfterWhatsTypedInTheMainBotsBox() throws {
        let model = AppModel.demo(now: now)
        model.showHomeDemo(now: now)
        guard case .ready(let bot) = model.mainBotState else {
            Issue.record("Home's main Bot isn't ready")
            return
        }
        model.drafts[bot.id] = "Hi"
        let item = NeedsYouItem.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))
        let message = try #require(NeedsYou.message(item, in: model))
        #expect(NeedsYou.draft(item, in: model))
        #expect(model.drafts[bot.id] == "Hi\n\n" + message)
        #expect(model.requestedContactID == bot.id)
        #expect(model.askHermesRequest == nil)
        // An empty box takes the message alone.
        model.drafts[bot.id] = "  "
        NeedsYou.draft(item, in: model)
        #expect(model.drafts[bot.id] == message)
    }

    @Test func aSecondPressOfTheSameRowDraftsItOnce() throws {
        let model = AppModel.demo(now: now)
        model.showHomeDemo(now: now)
        guard case .ready(let bot) = model.mainBotState else {
            Issue.record("Home's main Bot isn't ready")
            return
        }
        model.drafts[bot.id] = "x"
        let item = NeedsYouItem.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))
        let message = try #require(NeedsYou.message(item, in: model))
        NeedsYou.draft(item, in: model)
        NeedsYou.draft(item, in: model)
        #expect(model.drafts[bot.id] == "x\n\n" + message)
    }

    @Test func aRowWhoseJobIsRunningLeavesTheListAndTheCount() async {
        let model = AppModel.demo(now: now)
        // As Update in Settings › Gateway does.
        model.checkup.startUpdate()
        #expect(model.worthDoing.contains(.hermesUpdate(version: "0.23.7", current: "0.23.6")))
        let items = NeedsYou.items(in: model)
        #expect(!items.contains(.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))))
        #expect(items.count == 3)
        #expect(NeedsYou.count(in: model) == items.filter { !$0.isSetUp }.count)
        await model.checkup.cancelUpdate()
    }

    @Test func withNoMainBotAskHermesOpensOnTheMessageAsItIs() throws {
        let model = AppModel.demo(now: now)
        #expect(model.mainBotState == .missing)
        let item = NeedsYouItem.worthDoing(.pluginMissing(profiles: ["atlas", "ops"]))
        #expect(NeedsYou.draft(item, in: model))
        #expect(model.askHermesRequest?.message == NeedsYou.message(item, in: model))
        #expect(model.requestedContactID == nil)
        let update = NeedsYouItem.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))
        #expect(NeedsYou.draft(update, in: model))
        #expect(model.askHermesRequest?.message == NeedsYou.message(update, in: model))
    }

    @Test func iPhoneCantConnectDraftsNothing() {
        let model = AppModel.demo(now: now)
        #expect(!NeedsYou.draft(.worthDoing(.thisMacOnly), in: model))
        #expect(model.askHermesRequest == nil)
    }

    @Test func theGearCountEqualsWorthDoingAndIsZeroWithOnlyTheUpdate() {
        let model = AppModel.demo(now: now)
        #expect(model.worthDoingCount == NeedsYou.count(in: model))
        #expect(model.worthDoingCount == 4)
        model.showDemoNeeds(.one)
        model.showDemoPlugin(.update)
        #expect(model.worthDoing.contains(.usualPluginUpdate(version: UsualPlugin.version)))
        #expect(model.worthDoingCount == 1)
        model.showDemoNeeds(.none)
        model.showDemoPlugin(.update)
        #expect(model.worthDoingCount == 0)
    }
}

@MainActor
struct NeedsYouDemoTests {
    @Test func homeKeepsTheCheckupAfterASwitchSoHermesCanTakeTheMessage() {
        let model = AppModel.demo(now: Date(timeIntervalSince1970: 1_800_000_000))
        model.showDemoNeeds(.one)
        model.switchTo("demo-home")
        #expect(model.activeGateway?.id == "demo-home")
        #expect(NeedsYou.items(in: model) == [.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))])
        guard case .ready = model.mainBotState else {
            Issue.record("Home's main Bot isn't ready")
            return
        }
    }
}
