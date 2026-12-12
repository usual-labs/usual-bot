import Foundation
import Testing

@testable import HermesKit

/// Phone access against a scripted Hermes Mobile (`hermes-mobile-app-connector`'s `openapi.yaml`),
/// answered by `DemoPhone`.
@MainActor
@Suite("Phone access")
struct PhoneAccessTests {
    private static let credentials = PhoneCredentials(id: "phone-1", token: String(repeating: "t", count: 64))
    private static let lease = String(repeating: "l", count: 32)
    private static let setup = #"{"protocol_version":2,"plugin_version":"2.0.2","state":"ready","profiles":["scout"]}"#

    private static func pending(_ operation: String, _ arguments: String) -> String {
        """
        {"requests":[{"id":"r1","profile":"scout","device_id":"phone-1","operation":"\(operation)",\
        "arguments":\(arguments),"status":"running","created_at":1,"expires_at":2,"result":null,\
        "lease":"\(lease)"}]}
        """
    }

    private func make(
        setup: (Int, String) = (200, Self.setup), pending: String = #"{"requests":[]}"#,
        device: DemoPhone = DemoPhone(), defaults: UserDefaults = UserDefaults(suiteName: UUID().uuidString)!
    ) -> (PhoneAccess, ScriptedHTTP, AuthSession) {
        let http = ScriptedHTTP { request in
            let path = request.url?.path() ?? ""
            if path.hasSuffix("/setup") { return setup }
            if path.hasSuffix("/pending") { return (200, pending) }
            if path.contains("/results/") { return (200, "{}") }
            return (200, #"{"status":"registered"}"#)
        }
        let tokens = TokenSet(
            accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
            userID: "u1")
        let auth = AuthSession(gateway: testGateway, tokens: tokens, store: MemoryTokenStore(), http: http)
        let phone = PhoneAccess(device: device, auth: { auth }, defaults: defaults)
        phone.credentials = { _ in Self.credentials }
        phone.forgetCredentials = { _ in }
        phone.load(for: testGateway)
        return (phone, http, auth)
    }

    private func body(_ request: URLRequest?) throws -> [String: Any] {
        let data = try #require(request?.httpBody)
        return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func puts(_ http: ScriptedHTTP, to path: String) -> [URLRequest] {
        http.requests.filter { $0.httpMethod == "PUT" && $0.url?.path() == path }
    }

    private static let devicePath = "/api/plugins/hermes-mobile-app-connector/devices/phone-1"

    @Test func savesWhatIsOnAsGrantsAndAScope() async throws {
        let (phone, http, _) = make()
        await phone.set(PhoneChoices(readsCalendar: true, contacts: true), for: "scout")
        let put = try #require(puts(http, to: Self.devicePath).last)
        #expect(put.url?.query() == "profile=scout")
        let sent = try body(put)
        #expect(sent["grants"] as? [String] == ["calendar.read", "contacts.read"])
        #expect(sent["token"] as? String == Self.credentials.token)
        #expect(sent["features"] as? [String] == ["reminders.query", "reminders.update"])
        let scope = try #require(sent["scope"] as? [String: Any])
        // Turned on with no calendar chosen: every calendar on the phone.
        #expect(scope["calendar_ids"] as? [String] == DemoPhone.calendars.map(\.id))
        #expect((scope["calendars"] as? [[String: Any]])?.first?["title"] as? String == "Home")
        #expect(scope["contact_fields"] as? [String] == ["address", "birthday", "email", "phone"])
        #expect(scope["health_metrics"] as? [String] == [])
        #expect(phone.problems["scout"] == nil)
        #expect(phone.profilesWithAccess == ["scout"])
    }

    @Test func aKindSwitchedOnAsksIOSAndStaysOffWhenRefused() async throws {
        let device = DemoPhone(allowed: false)
        device.answers[.contacts] = .denied
        let (phone, http, _) = make(device: device)
        await phone.set(PhoneChoices(readsReminders: true, contacts: true), for: "scout")
        #expect(Set(device.asked) == [.reminders, .contacts])
        #expect(phone.choices(for: "scout") == PhoneChoices(readsReminders: true))
        #expect(try body(puts(http, to: Self.devicePath).last)["grants"] as? [String] == ["reminders.read"])
        // Asked once: the next change doesn't ask again.
        await phone.set(PhoneChoices(readsReminders: true, changesReminders: true), for: "scout")
        #expect(device.asked.count == 2)
    }

    @Test func turningEverythingOffTellsTheGateway() async throws {
        let (phone, http, _) = make()
        await phone.set(PhoneChoices(location: true), for: "scout")
        await phone.turnOffAll()
        #expect(try body(puts(http, to: Self.devicePath).last)["grants"] as? [String] == [])
        #expect(phone.profilesWithAccess.isEmpty)
    }

    @Test func answersWithTheArgumentsAsTheBotWroteThem() async throws {
        let arguments =
            #"{"start":"2026-12-10T00:00:00+01:00","end":"2026-12-11T00:00:00+01:00","calendar_ids":["demo-cal-work"]}"#
        let device = DemoPhone()
        let (phone, http, _) = make(pending: Self.pending("calendar.events", arguments), device: device)
        await phone.set(PhoneChoices(readsCalendar: true), for: "scout")
        await phone.answer("scout")
        let ran = try #require(device.ran.first)
        #expect(ran.arguments["calendar_ids"] == ["demo-cal-work"])
        let claim = try #require(http.requests.first { $0.url?.path().hasSuffix("/pending") == true })
        #expect(claim.value(forHTTPHeaderField: "X-Hermes-Mobile-Device-Token") == Self.credentials.token)
        #expect(claim.url?.query() == "profile=scout")
        let answer = try #require(http.requests.first { $0.url?.path().contains("/results/r1") == true })
        #expect(answer.value(forHTTPHeaderField: "X-Hermes-Mobile-Device-Token") == Self.credentials.token)
        let sent = try body(answer)
        #expect(sent["lease"] as? String == Self.lease)
        let result = try #require(sent["result"] as? [String: Any])
        #expect(result["status"] as? String == "succeeded")
        #expect(result["observed_at"] is String)
        #expect(((result["data"] as? [String: Any])?["events"] as? [Any])?.count == DemoPhone.week.count)
    }

    @Test func whatTheBotWasntGivenIsAnsweredUnavailableWithoutAsking() async throws {
        let device = DemoPhone()
        let (phone, http, _) = make(pending: Self.pending("contacts.search", #"{"query":"Ada"}"#), device: device)
        await phone.set(PhoneChoices(readsCalendar: true), for: "scout")
        await phone.answer("scout")
        #expect(device.ran.isEmpty)
        let answer = try #require(http.requests.first { $0.url?.path().contains("/results/r1") == true })
        let result = try #require(try body(answer)["result"] as? [String: Any])
        #expect(result["status"] as? String == "unavailable")
        #expect(result["error"] as? String == PhoneWords.notShared)
    }

    @Test func aBotWithNothingOnIsntAsked() async throws {
        let (phone, http, _) = make(pending: Self.pending("calendar.events", "{}"))
        await phone.answer("scout")
        #expect(!http.requests.contains { $0.url?.path().hasSuffix("/pending") == true })
    }

    @Test func withoutHermesMobileNothingIsSaved() async throws {
        let (phone, http, _) = make(setup: (404, #"{"detail":"Not Found"}"#))
        await phone.check()
        #expect(phone.phase == .missing)
        await phone.set(PhoneChoices(readsCalendar: true), for: "scout")
        #expect(puts(http, to: Self.devicePath).isEmpty)
    }

    @Test func tellsTheUsualBotPluginWhichBotsMayWakeThePhone() async throws {
        let (phone, http, _) = make()
        phone.pushDevice = { "push-1" }
        await phone.set(PhoneChoices(location: true), for: "scout")
        let flag = try #require(puts(http, to: "/api/plugins/usual-bot/devices/push-1").last)
        #expect(flag.url?.query() == "profile=scout")
        #expect(try body(flag)["phone"] as? Bool == true)
        await phone.set(PhoneChoices(), for: "scout")
        #expect(try body(puts(http, to: "/api/plugins/usual-bot/devices/push-1").last)["phone"] as? Bool == false)
    }

    @Test func onlyAPluginThatWakesThePhoneHearsTheFlag() {
        #expect(UsualPlugin.isOlder("0.19.0", than: UsualPlugin.phoneWakeVersion))
        #expect(UsualPlugin.isOlder(nil, than: UsualPlugin.phoneWakeVersion))
        #expect(!UsualPlugin.isOlder("0.20.0", than: UsualPlugin.phoneWakeVersion))
        #expect(!UsualPlugin.isOlder("0.21.3", than: UsualPlugin.phoneWakeVersion))
    }

    @Test func switchesAreKeptPerGatewayAndForgottenWithIt() async throws {
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        let (phone, http, auth) = make(defaults: defaults)
        await phone.set(PhoneChoices(readsReminders: true), for: "scout")
        let (again, _, _) = make(defaults: defaults)
        #expect(again.choices(for: "scout") == PhoneChoices(readsReminders: true))
        await phone.forget(on: auth)
        #expect(try body(puts(http, to: Self.devicePath).last)["grants"] as? [String] == [])
        let (after, _, _) = make(defaults: defaults)
        #expect(after.profilesWithAccess.isEmpty)
    }

    @Test func calendarsThatAreGoneShareNothing() {
        let scope = PhoneScope(
            PhoneChoices(readsCalendar: true, addsEvents: true, calendars: ["gone"]), allowed: { _ in true },
            calendars: DemoPhone.calendars)
        #expect(scope.grants.isEmpty)
        #expect(scope.calendars.isEmpty)
        let refused = PhoneScope(
            PhoneChoices(readsCalendar: true, calendars: ["demo-cal-home"], location: true),
            allowed: { $0 == .location }, calendars: DemoPhone.calendars)
        #expect(refused.grants == ["location.read"])
    }

    @Test func readsTheDatesBotsWrite() {
        #expect(PhoneTime.date("2026-12-10T09:00:00+01:00") == PhoneTime.date("2026-12-10T08:00:00Z"))
        #expect(PhoneTime.date("2026-12-10T08:00:00.250Z") != nil)
        #expect(PhoneTime.date("2026-12-10T09:00:00") == nil)
        #expect(PhoneTime.day("2026-12-10") == DateComponents(year: 2026, month: 12, day: 10))
        #expect(PhoneTime.day("2026-1-5") == nil)
        #expect(PhoneTime.day(DateComponents(year: 2026, month: 3, day: 7)) == "2026-03-07")
    }
}
