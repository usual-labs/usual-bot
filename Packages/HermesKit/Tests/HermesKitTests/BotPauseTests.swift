import Foundation
import Testing

@testable import HermesKit

@MainActor
struct BotPauseTests {
    private let defaults = UserDefaults(suiteName: "BotPauseTests-\(UUID().uuidString)")!
    private let gateway = try! GatewayAddress(parsing: "https://hermes.example.com")

    @Test func aPauseStaysOnTheDeviceForItsGateway() throws {
        let pauses = BotPauses(defaults: defaults)
        pauses.load(for: gateway)
        pauses.set(BotPause(since: .now, heldRoutines: ["lesson"]), for: "tutor")
        pauses.unload()
        #expect(!pauses.isPaused("tutor"))

        let again = BotPauses(defaults: defaults)
        again.load(for: gateway)
        #expect(again.pause(for: "tutor")?.heldRoutines == ["lesson"])

        let other = BotPauses(defaults: defaults)
        other.load(for: try GatewayAddress(parsing: "https://other.example.com"))
        #expect(!other.isPaused("tutor"))
    }

    @Test func twoDevicesPausesKeepBothTheirRoutines() {
        // The second device finds the first's routines already off; the copy's list keeps them.
        #expect(BotPauseCopy.union(["lesson", "quiz"], []) == ["lesson", "quiz"])
        #expect(BotPauseCopy.union(["lesson"], ["quiz", "lesson"]) == ["lesson", "quiz"])
    }

    @Test func theDemoShowsTutorPausedWithItsLessonHeld() throws {
        let model = AppModel.demo()
        let tutor = try #require(model.sidebarContacts.first { $0.id == "tutor" })
        #expect(tutor.pausedSince != nil)
        #expect(model.pauses.pause(for: "tutor")?.heldRoutines == ["lesson"])
        #expect(model.pausedBotCount == 1)
    }

    @Test func resumeTurnsOnOnlyWhatThePauseHeld() async throws {
        let model = AppModel.demo()
        let tutor = try #require(model.contacts.first { $0.id == "tutor" })
        await model.resumeBot(tutor)
        #expect(!model.pauses.isPaused("tutor"))
        let routines = model.routines(for: tutor).routines
        #expect(routines.first { $0.id == "lesson" }?.isOn == true)
        // Off before the pause, so it stays off.
        #expect(routines.first { $0.id == "review" }?.isOn == false)
    }

    @Test func pausingHoldsTheRoutinesThatWereOnAndResumePutsThemBack() async throws {
        let model = AppModel.demo()
        let atlas = try #require(model.contacts.first { $0.id == "atlas" })
        let list = model.routines(for: atlas)
        let wereOn = list.routines.filter { $0.isOn && !$0.isFinished }.map(\.id)
        #expect(!wereOn.isEmpty)

        await model.pauseBot(atlas)
        #expect(model.pauses.pause(for: "atlas")?.heldRoutines == wereOn)
        #expect(list.routines.allSatisfy { !$0.isOn })

        await model.resumeBot(atlas)
        #expect(!model.pauses.isPaused("atlas"))
        #expect(Set(list.routines.filter(\.isOn).map(\.id)) == Set(wereOn))
    }

    @Test func pauseEveryBotThenResumeAll() async {
        let model = AppModel.demo()
        await model.pauseEveryBot()
        #expect(model.everyBotPaused)
        await model.resumeEveryBot()
        #expect(model.pausedBotCount == 0)
    }

    @Test func aPauseFromAnotherDeviceShowsAndGoesWhenResumedThere() throws {
        let model = offlineModel()
        model.pauses.load(for: gateway)
        let paused = try rows(
            #"{"profiles":[{"name":"tutor","ui_meta":{"usual-bot":{"pause":{"since":1800000000,"routines":["lesson"]}}}}]}"#
        )
        model.adoptGatewayPauses(paused)
        let pause = try #require(model.pauses.pause(for: "tutor"))
        #expect(pause.heldRoutines == ["lesson"])
        #expect(pause.since == Date(timeIntervalSince1970: 1_800_000_000))

        model.adoptGatewayPauses(try rows(#"{"profiles":[{"name":"tutor"}]}"#))
        #expect(!model.pauses.isPaused("tutor"))
    }

    @Test func aPauseTheGatewayNeverTookStaysWhenItHasNoCopy() throws {
        let model = offlineModel()
        model.pauses.load(for: gateway)
        model.pauses.set(BotPause(since: .now, heldRoutines: ["lesson"]), for: "tutor")
        model.adoptGatewayPauses(try rows(#"{"profiles":[{"name":"tutor"}]}"#))
        #expect(model.pauses.isPaused("tutor"))
    }

    /// A model with no gateway behind it, for what the roster brings in.
    private func offlineModel() -> AppModel {
        AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
    }

    private func rows(_ json: String) throws -> [ProfileRow] {
        try JSONDecoder.gateway.decode(ProfileList.self, from: Data(json.utf8)).profiles
    }
}
