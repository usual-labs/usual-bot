import Foundation
import Testing

@testable import HermesKit

/// Hermes 1.0's free model: offered only when Hermes has it, and set the way Desktop sets it.
@MainActor
struct FreeModelTests {
    @Test func offeredOnlyWhenItCarriesReplies() {
        let offered = FreeModel.offered(
            by: [
                "has_guest": true, "enabled": true, "available": true, "notice_pending": false,
                "model": "nous/welcome", "label": "Nous · free tier",
            ])
        #expect(offered == FreeModel(model: "nous/welcome", label: "Nous · free tier"))
        // Claimable here but not claimed: only Hermes's own Desktop can claim it.
        #expect(
            FreeModel.offered(
                by: [
                    "has_guest": false, "enabled": true, "available": false, "notice_pending": false,
                    "model": "nous/welcome", "label": "Nous · free tier",
                ]) == nil)
        #expect(FreeModel.offered(by: [:]) == nil)
    }

    @Test func opensOnlyACheckThatNeedsAPerson() {
        func check(_ challenge: JSONValue) -> URL? {
            FreeModel.offered(
                by: ["available": true, "model": "nous/welcome", "label": "Nous · free tier", "challenge": challenge]
            )?.check
        }
        let page = "https://portal.example.com/check/abc"
        #expect(check(["type": "browser", "url": .string(page), "required": true]) == URL(string: page))
        #expect(check(["type": "browser", "url": .string(page), "required": false]) == nil)
        #expect(check(["type": "browser", "url": "http://portal.example.com/check", "required": true]) == nil)
    }

    @Test func useFreeModelSetsItAsTheMainDefault() async throws {
        let http = ScriptedHTTP { _ in (200, #"{"ok":true}"#) }
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        let setup = ModelSetup(auth: { auth }, channel: { nil })
        setup.current = ModelSetup.Choice(provider: "openrouter", providerName: "OpenRouter", model: "x-ai/grok-5")
        setup.freeModel = FreeModel(model: "nous/welcome", label: "Nous · free tier")
        #expect(!setup.usesFreeModel)

        #expect(await setup.useFreeModel() == .switched)
        let request = try #require(http.requests.last)
        #expect(request.url?.path.hasSuffix("/api/model/set") == true)
        let sent = try #require(request.httpBody)
        let body = try JSONDecoder().decode([String: JSONValue].self, from: sent)
        #expect(body["scope"] == "main")
        #expect(body["provider"] == "nous")
        #expect(body["model"] == "nous/welcome")
        #expect(setup.usesFreeModel)
        #expect(setup.notice == "The free model is now the default.")
    }

    @Test func notOfferedMeansNothingToUse() async {
        let setup = ModelSetup(auth: { nil }, channel: { nil })
        #expect(!setup.usesFreeModel)
        guard case .failed = await setup.useFreeModel() else {
            Issue.record("Expected a failure without a free model")
            return
        }
    }
}
