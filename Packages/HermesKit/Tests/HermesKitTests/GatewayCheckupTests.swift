import Foundation
import Testing

@testable import HermesKit

@MainActor
struct GatewayCheckupTests {
    @Test func anUpdateIsOfferedOnlyWhenHermesCanApplyItAndIsNotSteppingBack() throws {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let json = #"""
            {"install_method": "git", "current_version": "0.23.6", "update_available": true,
             "can_apply": true, "source_version": "0.23.7", "behind": 4}
            """#
        let check = try decoder.decode(HermesUpdateCheck.self, from: Data(json.utf8))
        #expect(check.isOffered)
        #expect(check.sourceVersion == "0.23.7")
        #expect(check.currentVersion == "0.23.6")

        // Docker and apt installs update elsewhere.
        #expect(!HermesUpdateCheck(updateAvailable: true, canApply: false).isOffered)
        #expect(!HermesUpdateCheck(updateAvailable: true, canApply: true, rollbackTo: "0.23.5").isOffered)
    }

    @Test func progressCountsOnlyTheReceiptOfThisRun() {
        let other = UpdateReceiptSummary(outcome: "success", actionId: "older", postVersion: "0.23.5")
        #expect(HermesUpdateProgress.read(receipt: other, actionID: "mine", waitingOn: 2) == .waiting(count: 2))
        #expect(HermesUpdateProgress.read(receipt: other, actionID: "mine", waitingOn: 0) == .updating)

        let running = UpdateReceiptSummary(outcome: "running", actionId: "mine")
        #expect(HermesUpdateProgress.read(receipt: running, actionID: "mine", waitingOn: nil) == .updating)

        let done = UpdateReceiptSummary(outcome: "partial", actionId: "mine", postVersion: "0.23.7")
        #expect(HermesUpdateProgress.read(receipt: done, actionID: "mine", waitingOn: 1) == .done(version: "0.23.7"))

        let failed = UpdateReceiptSummary(outcome: "interrupted", actionId: "mine")
        guard case .failed = HermesUpdateProgress.read(receipt: failed, actionID: "mine", waitingOn: nil) else {
            Issue.record("An interrupted update isn't a failure")
            return
        }
    }

    @Test func cancelIsOfferedOnlyBeforeTheRestart() {
        #expect(HermesUpdateProgress.waiting(count: 1).canCancel)
        #expect(HermesUpdateProgress.updating.canCancel)
        #expect(!HermesUpdateProgress.restarting.canCancel)
        #expect(HermesUpdateProgress.restarting.isRunning)
        #expect(!HermesUpdateProgress.done(version: nil).isRunning)
    }

    @Test func theModelRowNamesTheProviderAsPeopleKnowIt() {
        #expect(MainModelInfo(model: "Hermes 4", provider: "nous").label == "Nous Portal · Hermes 4")
        #expect(MainModelInfo(model: "my-model", provider: "lab-x").label == "lab-x · my-model")
        #expect(MainModelInfo(model: "", provider: "nous").label == nil)
    }

    @Test func theDemoNamesTheBotsMissingThePlugin() {
        let model = AppModel.demo()
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["atlas", "ops"]))
        #expect(model.worthDoing.map(\.id).contains("plugin-missing"))
        #expect(model.botName(profile: "atlas") == "Atlas")
        #expect(model.botName(profile: "ops") == "Ops")
    }

    @Test func homeDemoMissingBotsAreHomeBotsWithDisplayNames() {
        let model = AppModel.demo()
        model.showDemoHome()
        guard case .pluginMissing(let profiles) = model.worthDoing.first else {
            Issue.record("Home's demo should name missing Bots on Home")
            return
        }
        #expect(!profiles.contains("atlas") && !profiles.contains("ops"))
        #expect(profiles.count == 2)
        for profile in profiles {
            #expect(model.botName(profile: profile) != profile)
        }
    }

    @Test func theDemoOffersThePluginAndAnUpdateUntilTheyRun() async throws {
        let model = AppModel.demo()
        #expect(
            model.worthDoing.map(\.id) == ["plugin-missing", "hermes-update", "config-problems", "plugin-updates"])
        #expect(model.worthDoingCount == 4)

        model.checkup.pollInterval = .zero
        await model.checkup.installThePlugin()
        #expect(model.checkup.pluginProgress == .done)
        // The row asks for a restart, which still counts, then stays to say it's on.
        #expect(model.worthDoingCount == 4)
        await model.checkup.restartToFinish()
        #expect(model.worthDoingCount == 3)
    }

    @Test func missingBrokenAndRestartEachAddOneAndTheQuietUpdateAddsNone() {
        let model = AppModel.demo()
        #expect(model.worthDoingCount == 4)

        model.showDemoPlugin(.missing)
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["atlas", "ops"]))
        #expect(model.worthDoingNow.contains(.pluginMissing(profiles: ["atlas", "ops"])))

        model.showDemoPlugin(.broken)
        #expect(model.worthDoing.first == .pluginBroken(profiles: ["default"]))
        #expect(model.worthDoingNow.contains(.pluginBroken(profiles: ["default"])))

        model.showDemoPlugin(.restart)
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
        #expect(model.worthDoingNow.contains(.pluginRestart(notificationsAway: false)))

        let update = AppModel.demo()
        update.showDemoPlugin(.update)
        #expect(update.worthDoing.contains(.usualPluginUpdate(version: UsualPlugin.version)))
        #expect(!update.worthDoingNow.contains(.usualPluginUpdate(version: UsualPlugin.version)))
        let healthy = AppModel.demo()
        healthy.showDemoPlugin(.healthy)
        #expect(healthy.worthDoingNow.count == update.worthDoingNow.count)
    }

    @Test func pluginRowsPreferRestartThenBrokenThenMissingThenUpdate() {
        let model = AppModel.demo()
        model.showDemoPlugin(.update)
        #expect(model.worthDoing.contains(.usualPluginUpdate(version: UsualPlugin.version)))
        model.showDemoPlugin(.missing)
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["atlas", "ops"]))
        #expect(!model.worthDoing.contains(.usualPluginUpdate(version: UsualPlugin.version)))
        model.showDemoPlugin(.broken)
        #expect(model.worthDoing.first == .pluginBroken(profiles: ["default"]))
        model.showDemoPlugin(.restart)
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
    }

    @Test func youreInShowsOncePerAddress() throws {
        let model = AppModel.demo()
        model.defaults.removeObject(forKey: "youreInShown")
        let gateway = SavedGateway(address: try GatewayAddress(parsing: "https://hermes.example.com"))
        model.offerYoureIn(gateway)
        #expect(model.youreIn == gateway.id)

        model.youreIn = nil
        model.offerYoureIn(SavedGateway(address: gateway.address))
        #expect(model.youreIn == nil)
        model.defaults.removeObject(forKey: "youreInShown")
    }

    @Test func theWelcomesChoiceDecidesWhatFollowsSignIn() throws {
        let model = AppModel.demo()
        let gateway = SavedGateway(address: try GatewayAddress(parsing: "https://hermes.example.com"))

        model.firstRunPath = .moving
        model.startAfterSignIn(gateway, firstTime: true)
        #expect(model.requestedBringOver)
        #expect(model.youreIn == nil)
        #expect(model.firstRunPath == nil)

        model.firstRunPath = .new
        model.startAfterSignIn(gateway, firstTime: false)
        #expect(model.requestedFirstBot)
        #expect(model.youreIn == nil)

        model.firstRunPath = .hermes
        model.startAfterSignIn(gateway, firstTime: false)
        #expect(model.youreIn == nil)
        model.startAfterSignIn(gateway, firstTime: true)
        #expect(model.youreIn == gateway.id)
    }

    @Test func reachFollowsTheAddress() throws {
        #expect(GatewayReach(try GatewayAddress(parsing: "http://127.0.0.1:9120")) == .thisMachineOnly)
        #expect(GatewayReach(try GatewayAddress(parsing: "http://100.101.102.103:9120")) == .tailnet)
        #expect(GatewayReach(try GatewayAddress(parsing: "http://192.168.1.20:9120")) == .localNetwork)
        #expect(GatewayReach(try GatewayAddress(parsing: "https://hermes.example.com")) == .internet)
    }

    @Test func aLoopbackGatewayIsThisMacOnly() throws {
        #expect(try GatewayAddress(parsing: "http://127.0.0.1:9119").isLoopback)
        #expect(try GatewayAddress(parsing: "http://localhost:9119").isLoopback)
        #expect(try !GatewayAddress(parsing: "http://100.101.102.103:9119").isLoopback)
    }
}
