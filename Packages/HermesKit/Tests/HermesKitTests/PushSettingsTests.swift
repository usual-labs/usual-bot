import Foundation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
@Suite("Push settings")
struct PushSettingsTests {
    private static let registration = PushRelay.Registration(
        id: "dev1", secret: "s", sendKey: "send-key", sealKey: Data(repeating: 7, count: 32), token: "ab",
        environment: "sandbox")

    /// Push settings hold their model weakly, so tests that only keep `push` keep the model here.
    private static var models: [AppModel] = []

    private final class Requests: Sendable {
        let log = Mutex<[(String, String)]>([])
        var lines: [String] { log.withLock { $0.map(\.0) } }
        func body(_ line: String) -> String? { log.withLock { $0.last { $0.0 == line }?.1 } }
    }

    /// A signed-in model whose gateway answers `settings`, and records every request. `oldPlugins`:
    /// the gateway has `usual-push` from before the plugins merged, and no `usual-bot`.
    private func makeModel(
        settings: String = #"{"devices":[]}"#, status: Int = 200, oldPlugins: Bool = false,
        dropsFirstPresence: Bool = false
    ) async throws -> (
        PushSettings, AppModel, Requests
    ) {
        let requests = Requests()
        let presences = Mutex(0)
        let store = MemoryTokenStore()
        let tokens = TokenSet(
            accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
            userID: "u1")
        try store.save(tokens, for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let model = AppModel(
            tokenStore: store,
            http: ScriptedHTTP { request in
                let line = "\(request.httpMethod ?? "") \(request.url?.path() ?? "")"
                let body = request.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? ""
                requests.log.withLock { $0.append((line, body)) }
                if dropsFirstPresence, line.hasSuffix("/presence"),
                    presences.withLock({
                        $0 += 1; return $0
                    }) == 1
                {
                    throw URLError(.networkConnectionLost)
                }
                if oldPlugins, line.contains("/api/plugins/usual-bot/") { return (404, #"{"detail":"Not Found"}"#) }
                if request.url?.lastPathComponent == "settings" { return (status, settings) }
                if line.hasPrefix("PUT /api/plugins/usual-"), line.contains("/devices") {
                    return (200, #"{"id":"dev1","muted":[]}"#)
                }
                return (200, "{}")
            }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.relay = PushRelay(relay: URL(string: "https://relay.example.com")!, registration: Self.registration)
        model.setForeground(false)
        await model.restore()
        Self.models.append(model)
        return (model.push, model, requests)
    }

    @Test func aGatewayWithoutThePluginSaysSo() async throws {
        let (push, _, _) = try await makeModel(settings: "{}", status: 404)
        await push.refresh()
        #expect(push.phase == .notInstalled)
        #expect(!push.isActive)
    }

    @Test func aGatewayWithThePluginsFromBeforeTheMergeIsUsedAndOfferedTheUpdate() async throws {
        let (push, _, requests) = try await makeModel(settings: #"{"version":"0.5.1","devices":[]}"#, oldPlugins: true)
        await push.refresh()
        #expect(push.isActive)
        #expect(push.pluginVersion == "0.5.1")
        #expect(push.needsUpdate)
        #expect(requests.body("PUT /api/plugins/usual-push/devices/dev1") != nil)
    }

    @Test func thisBuildsPluginNeedsNoUpdate() async throws {
        let (push, _, _) = try await makeModel(settings: #"{"version":"\#(UsualPlugin.version)","devices":[]}"#)
        await push.refresh()
        #expect(!push.needsUpdate)
        #expect(UsualPlugin.isOlder("0.5.1"))
        #expect(UsualPlugin.isOlder(nil))
        #expect(UsualPlugin.isOlder("0.20.0"))
        #expect(UsualPlugin.isOlder("0.21.0"))
        #expect(UsualPlugin.isOlder("0.21.1"))
        #expect(UsualPlugin.isOlder("0.22.0"))
        #expect(!UsualPlugin.isOlder("0.23.0"))
        #expect(!UsualPlugin.isOlder(UsualPlugin.version))
    }

    @Test func aNewDeviceGivesTheGatewayItsKeysAndChoices() async throws {
        let (push, _, requests) = try await makeModel()
        push.currentChoices = { .init(previews: false) }
        await push.refresh()
        #expect(push.isActive)
        let body = try #require(requests.body("PUT /api/plugins/usual-bot/devices/dev1"))
        #expect(body.contains(#""send_key":"send-key""#))
        #expect(body.contains(#""seal_key":"\#(Self.registration.sealKey.base64EncodedString())""#))
        #expect(body.contains(#""relay":"https:\/\/relay.example.com""#))
        #expect(body.contains(#""previews":false"#))
    }

    @Test func aKnownDeviceIsntAddedAgainAndKeepsWhatItMuted() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com","muted":["forge"]}]}"#)
        await push.refresh()
        #expect(push.isActive)
        #expect(push.muted == ["forge"])
        #expect(!requests.lines.contains { $0.hasPrefix("PUT") })
    }

    @Test func mutingABotSendsTheWholeList() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com","muted":["forge"]}]}"#)
        await push.refresh()
        try await push.setMuted("atlas", true)
        let body = try #require(requests.body("PUT /api/plugins/usual-bot/devices/dev1"))
        #expect(body.contains(#""muted":["atlas","forge"]"#))
    }

    @Test func aTestNamesThisDevice() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        try await push.sendTest()
        #expect(requests.body("POST /api/plugins/usual-bot/test") == #"{"device":"dev1"}"#)
    }

    @Test func aRelayAtANewAddressIsToldToTheGatewayAgain() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://old.example.com","muted":["forge"]}]}"#)
        await push.refresh()
        #expect(push.isActive)
        let body = try #require(requests.body("PUT /api/plugins/usual-bot/devices/dev1"))
        #expect(body.contains(#""relay":"https:\/\/relay.example.com""#))
    }

    @Test func signingOutTakesThisDeviceOffTheGateway() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com","muted":["forge"]}]}"#)
        await push.refresh()
        model.signOut()
        #expect(!push.isActive)
        #expect(push.muted.isEmpty)
        try await waitUntil { requests.lines.contains("DELETE /api/plugins/usual-bot/devices/dev1") }
    }

    @Test func theGatewayIsToldWhichOfThisDevicesGatewaysItIs() async throws {
        let (push, model, requests) = try await makeModel()
        await push.refresh()
        let body = try #require(requests.body("PUT /api/plugins/usual-bot/devices/dev1"))
        #expect(body.contains(#""gateway":"\#(model.gateways[0].id)""#))
    }

    @Test func aNewerPluginThatDoesntKnowTheGatewayIsToldAgain() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"version":"0.5.0","devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        #expect(push.tagsGateway)
        #expect(requests.body("PUT /api/plugins/usual-bot/devices/dev1") != nil)
    }

    @Test func anOlderPluginIsntToldAgainEachTime() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        #expect(!push.tagsGateway)
        #expect(requests.body("PUT /api/plugins/usual-bot/devices/dev1") == nil)
        // One gateway can't be confused with another; with two, Settings asks for the update.
        #expect(!model.pushPluginNeedsUpdate)
        model.gateways.append(SavedGateway(address: try GatewayAddress(parsing: "https://hermes.example.com")))
        #expect(model.pushPluginNeedsUpdate)
    }

    @Test func turningAGatewaysNotificationsOffTakesThisDeviceOffIt() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        model.gatewayList.keepsNames = false
        await push.refresh()
        #expect(push.isActive)
        await model.setNotifications(false)
        #expect(!push.isActive)
        #expect(model.activeGateway?.notifies == false)
        #expect(requests.lines.contains("DELETE /api/plugins/usual-bot/devices/dev1"))
        #expect(requests.body("PUT /api/plugins/usual-bot/devices/dev1") == nil)
    }

    @Test func leavingAGatewaySaysNoChatIsOpenThere() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        model.gatewayList.keepsNames = false
        await push.refresh()
        push.isWindowFocused = true
        await push.report(visible: "forge", names: [:])
        model.gateways.append(SavedGateway(address: try GatewayAddress(parsing: "https://hermes.example.com")))
        model.switchTo(model.gateways[1].id)
        try await waitUntil { requests.lines.filter { $0.hasSuffix("/presence") }.count == 2 }
        #expect(presence(requests).last?.contains(#""chat""#) == false)
    }

    private func presence(_ requests: Requests) -> [String] {
        requests.log.withLock { $0.filter { $0.0.hasSuffix("/presence") }.map(\.1) }
    }

    @Test func anOpenChatRepeatsSoTheGatewayKeepsItQuiet() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        push.isWindowFocused = true
        await push.report(visible: "forge", names: [:])
        await push.report(visible: "forge", names: [:])
        let sent = presence(requests)
        #expect(sent.count == 2)
        #expect(sent.allSatisfy { $0.contains(#""chat":"forge""#) && $0.contains(#""device":"dev1""#) })
    }

    @Test func aReportOnAConnectionTheGatewayJustClosedIsSentAgain() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#, dropsFirstPresence: true)
        await push.refresh()
        push.isWindowFocused = true
        await push.report(visible: "forge", names: [:])
        let sent = presence(requests)
        #expect(sent.count == 2)
        #expect(sent.allSatisfy { $0.contains(#""chat":"forge""#) })
    }

    @Test func noChatIsSaidOnceSoAMacCantOverruleAPhoneInUse() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        push.isWindowFocused = true
        await push.report(visible: "forge", names: [:])
        push.isWindowFocused = false
        await push.report(visible: "forge", names: [:])
        await push.report(visible: "forge", names: [:])
        let sent = presence(requests)
        #expect(sent.count == 2)
        #expect(sent.last?.contains(#""chat""#) == false)
    }

    @Test func usingTheAppRepeatsEvenWithNoChatOpenSoThisDeviceHearsFirst() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        push.isAway = { false }
        push.isWindowFocused = true
        await push.report(visible: nil, names: [:])
        await push.report(visible: nil, names: [:])
        let sent = presence(requests)
        #expect(sent.count == 2)
        #expect(sent.allSatisfy { $0.contains(#""active":true"#) && !$0.contains(#""chat""#) })
    }

    @Test func steppingAwayFromAFocusedWindowIsSaidOnce() async throws {
        let (push, _, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        var away = false
        push.isAway = { away }
        push.isWindowFocused = true
        await push.report(visible: nil, names: [:])
        away = true
        await push.report(visible: nil, names: [:])
        await push.report(visible: nil, names: [:])
        let sent = presence(requests)
        #expect(sent.count == 2)
        #expect(sent.last?.contains(#""active":false"#) == true)
    }

    /// A Mac left with the app in front and a chat on screen. Past a minute it no longer hears
    /// first, but you may still be watching the reply: the chat stays open, and held, with the
    /// device in use. Past two minutes you aren't reading it: no chat, so your other devices hear.
    @Test func aChatOnScreenIsSaidOpenUntilTwoMinutesIdle() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        var idle: TimeInterval = 0
        model.idleNow = { UserIdle.State(seconds: idle) }
        push.isWindowFocused = true
        for seconds in [59.0, 61, 119, 121] {
            idle = seconds
            model.checkAway()
            await push.report(visible: "forge", names: [:])
        }
        let sent = presence(requests)
        #expect(sent.count == 4)
        for at59to119 in sent.prefix(3) {
            #expect(at59to119.contains(#""chat":"forge""#))
            #expect(at59to119.contains(#""active":true"#))
        }
        #expect(sent.last?.contains(#""chat""#) == false)
        #expect(sent.last?.contains(#""active":false"#) == true)
    }

    /// With no chat on screen, a minute idle is enough not to hear first.
    @Test func withNoChatOnScreenAMinuteIdleIsNotInUse() async throws {
        let (push, model, requests) = try await makeModel(
            settings: #"{"devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        await push.refresh()
        var idle: TimeInterval = 59
        model.idleNow = { UserIdle.State(seconds: idle) }
        push.isWindowFocused = true
        model.checkAway()
        await push.report(visible: nil, names: [:])
        idle = 61
        model.checkAway()
        await push.report(visible: nil, names: [:])
        let sent = presence(requests)
        #expect(sent.first?.contains(#""active":true"#) == true)
        #expect(sent.last?.contains(#""active":false"#) == true)
    }

    @Test func theQuickPanelCountsAsFocus() async throws {
        let (_, model, _) = try await makeModel()
        #expect(!model.isFocused)
        model.setPanelOpen(true)
        #expect(model.isFocused)
        model.setWindowFocused(true)
        model.setPanelOpen(false)
        #expect(model.isFocused)
        model.setWindowFocused(false)
        #expect(!model.isFocused)
    }

    @Test func aNotificationLinkOpensItsChat() async throws {
        let (_, model, _) = try await makeModel()
        model.open(URL(string: "usualbot://chat/head-of-sales")!)
        #expect(model.requestedContactID == "head-of-sales")
        model.open(URL(string: "usualbot://chat/room%3Aabc-123")!)
        #expect(model.requestedContactID == "room:abc-123")
    }

    @Test func anyOtherLinkDoesNothing() async throws {
        let (_, model, _) = try await makeModel()
        model.open(URL(string: "usualbot://settings/x")!)
        model.open(URL(string: "https://chat/forge")!)
        model.open(URL(string: "usualbot://chat/a/b")!)
        #expect(model.requestedContactID == nil)
    }

    @Test func theGatewaysLevelsAndMutesHoldOnEveryDevice() async throws {
        let until = Date.now.addingTimeInterval(600).timeIntervalSince1970
        let (push, _, _) = try await makeModel(
            settings:
                #"{"version":"0.17.0","devices":[],"alerts":[{"chat":"my_bot","level":"needs_you","muted":false},{"chat":"room:abc","level":"all","muted":true,"until":\#(until)}]}"#
        )
        await push.refresh()
        #expect(push.alertsOnGateway)
        // Kept as the gateway spelled it: not read as snake case.
        #expect(push.alerts(for: "my_bot").level == .needsYou)
        #expect(!push.allows("my_bot", needsYou: false))
        #expect(push.allows("my_bot", needsYou: true))
        #expect(push.isQuiet("room:abc"))
        #expect(!push.allows("room:abc", needsYou: true))
        #expect(push.allows("forge", needsYou: false))
    }

    @Test func anOlderPluginLeavesTheLevelsToThisDevice() async throws {
        let (push, _, requests) = try await makeModel(settings: #"{"version":"0.16.0","devices":[]}"#)
        await push.refresh()
        #expect(!push.alertsOnGateway)
        #expect(push.alertsHereOnly != nil)
        try await push.setLevel(.nothing, for: "forge")
        #expect(push.alerts(for: "forge").level == .nothing)
        #expect(!requests.lines.contains { $0.contains("/alerts/") })
    }

    @Test func savingALevelPutsItOnTheGateway() async throws {
        let (push, _, requests) = try await makeModel(settings: #"{"version":"0.17.0","devices":[],"alerts":[]}"#)
        await push.refresh()
        try await push.mute("room:abc", for: .untilTurnedOn)
        let sent = try #require(requests.log.withLock { $0.last { $0.0.contains("/alerts/room") } })
        #expect(sent.0.hasPrefix("PUT /api/plugins/usual-bot/alerts/"))
        #expect(sent.1.contains(#""muted":true"#))
    }
}
