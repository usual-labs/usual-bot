import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct NeedsYouTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private static let restart =
        "You can't restart Hermes yourself, so when you've finished, tell me and ask me to send /restart here."

    // MARK: - Which rows, in which order, and the count

    @Test func everythingWorthDoingIsListedInItsOrderAndCounted() {
        let model = AppModel.demo(now: now)
        #expect(
            NeedsYou.items(in: model) == [
                .worthDoing(.notifications(isUpdate: false)),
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
        #expect(!NeedsYouItem.worthDoing(.thisMacOnly).isSetUp)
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
            NeedsYou.message(.worthDoing(.notifications(isUpdate: false)), in: model)
                == "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        #expect(
            NeedsYou.message(.worthDoing(.notifications(isUpdate: true)), in: model)
                == "Update the Usual Bot plugin to its newest version on the main Bot (Hermes profile `default`), which the other Bots share. It's the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub. "
                + Self.restart)
        #expect(BotRestart.askForIt == Self.restart)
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
        let item = NeedsYouItem.worthDoing(.hermesUpdate(version: "0.23.7", current: "0.23.6"))
        #expect(NeedsYou.draft(item, in: model))
        #expect(model.askHermesRequest?.message == NeedsYou.message(item, in: model))
        #expect(model.requestedContactID == nil)
    }

    @Test func iPhoneCantConnectDraftsNothing() {
        let model = AppModel.demo(now: now)
        #expect(!NeedsYou.draft(.worthDoing(.thisMacOnly), in: model))
        #expect(model.askHermesRequest == nil)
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
