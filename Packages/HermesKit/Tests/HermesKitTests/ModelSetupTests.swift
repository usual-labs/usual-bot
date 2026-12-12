import Foundation
import Testing

@testable import HermesKit

/// The Model page's reads and changes: what Hermes's routes say, checking a key before it's saved,
/// and never reading one back.
@MainActor
struct ModelSetupTests {
    private func setup(_ http: ScriptedHTTP) -> ModelSetup {
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        return ModelSetup(auth: { auth }, channel: { nil })
    }

    private static let openRouter = ModelSetup.Key(
        name: "OPENROUTER_API_KEY", provider: "openrouter", providerName: "OpenRouter", isSet: false, page: nil)

    @Test func readsAccountsAndShowsOnlyWhatItCanSignInTo() {
        let accounts = ModelSetup.accounts(
            in: [
                "providers": [
                    [
                        "id": "nous", "name": "Nous Portal", "flow": "device_code", "disconnectable": true,
                        "status": ["logged_in": true, "token_preview": "…abcd"],
                    ],
                    ["id": "spotify", "name": "Spotify", "flow": "pkce", "status": ["logged_in": false]],
                    [
                        "id": "anthropic", "name": "Anthropic Account", "flow": "external",
                        "cli_command": "hermes auth add anthropic", "status": ["logged_in": false],
                    ],
                ]
            ])
        #expect(accounts.map(\.id) == ["nous", "spotify", "anthropic"])
        #expect(accounts[0].isSignedIn && accounts[0].canSignOut && accounts[0].flow == .deviceCode)
        #expect(accounts[1].flow == .browser)
        #expect(accounts.filter(\.isShown).map(\.id) == ["nous", "spotify"])
    }

    // Hermes 1.0 counts its free trial's anonymous guest as signed in to Nous (`free_tier`).
    @Test func theFreeTrialIsntASignIn() {
        let accounts = ModelSetup.accounts(
            in: [
                "providers": [
                    [
                        "id": "nous", "name": "Nous Portal", "flow": "device_code", "disconnectable": true,
                        "status": ["logged_in": true, "free_tier": true],
                    ]
                ]
            ])
        #expect(accounts.count == 1)
        #expect(accounts.first?.isSignedIn == false)
        #expect(accounts.first?.isFreeTrial == true)
        #expect(accounts.first?.isShown == true)
    }

    @Test func readsEachProvidersMainKeyAndNothingOfItsValue() {
        let keys = ModelSetup.keys(
            in: [
                "OPENROUTER_API_KEY": [
                    "is_set": true, "redacted_value": "sk-…1234", "provider": "openrouter",
                    "provider_label": "OpenRouter", "provider_primary": true, "url": "https://openrouter.ai/keys",
                ],
                "OPENROUTER_BASE_URL": [
                    "is_set": false, "provider": "openrouter", "provider_primary": false, "advanced": true,
                ],
                "TELEGRAM_BOT_TOKEN": ["is_set": true, "category": "messaging"],
                "GEMINI_API_KEY": [
                    "is_set": false, "provider": "gemini", "provider_label": "Google Gemini",
                    "provider_primary": true, "url": "javascript:alert(1)",
                ],
            ])
        #expect(keys.map(\.name) == ["GEMINI_API_KEY", "OPENROUTER_API_KEY"])
        #expect(keys[1].isSet && keys[1].page?.host == "openrouter.ai")
        // Only web pages open on this device.
        #expect(keys[0].page == nil)
    }

    @Test func readsYourOwnServers() {
        let endpoints = ModelSetup.endpoints(
            in: [
                "endpoints": [
                    [
                        "id": "studio", "name": "Studio", "base_url": "http://100.101.102.103:1234/v1",
                        "model": "qwen3-32b", "is_current": true, "api_key_preview": "…9f",
                    ],
                    ["id": "broken"],
                ]
            ])
        #expect(endpoints.map(\.id) == ["studio"])
        #expect(endpoints.first?.isInUse == true)
    }

    @Test func aGatewayWithoutModelRoutesHidesThePage() async {
        let http = ScriptedHTTP { _ in (404, #"{"detail":"Not Found"}"#) }
        let setup = setup(http)
        await setup.refresh()
        #expect(setup.phase == .unsupported)
    }

    @Test func aKeyTheProviderTurnsDownIsNotSaved() async {
        let http = ScriptedHTTP { request in
            request.url?.path == "/api/providers/validate"
                ? (200, #"{"ok":false,"reachable":true,"message":"That API key was rejected."}"#)
                : (200, "{}")
        }
        let setup = setup(http)
        #expect(await setup.save("bad-key", for: Self.openRouter) == false)
        #expect(setup.problem == "That API key was rejected.")
        #expect(http.requests.map { $0.httpMethod ?? "" } == ["POST"])
    }

    @Test func aKeyIsCheckedThenSavedAndNeverReadBack() async throws {
        let http = ScriptedHTTP { request in
            switch request.url?.path {
            case "/api/providers/validate": (200, #"{"ok":true,"reachable":true,"message":""}"#)
            case "/api/model/info": (200, #"{"model":"Hermes-4-405B","provider":"nous"}"#)
            default: (200, "{}")
            }
        }
        let setup = setup(http)
        #expect(await setup.save("  sk-or-secret \n", for: Self.openRouter))
        let calls = http.requests.map { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" }
        #expect(Array(calls.prefix(2)) == ["POST /api/providers/validate", "PUT /api/env"])
        #expect(!calls.contains { $0.contains("reveal") })
        let saved = try #require(http.requests[1].httpBody)
        let body = try JSONDecoder().decode([String: JSONValue].self, from: saved)
        #expect(body["key"] == "OPENROUTER_API_KEY")
        #expect(body["value"] == "sk-or-secret")
        // The key went in those two requests' bodies and nowhere else.
        for request in http.requests.dropFirst(2) {
            #expect(!(request.url?.absoluteString.contains("sk-or-secret") ?? false))
            #expect(!String(decoding: request.httpBody ?? Data(), as: UTF8.self).contains("sk-or-secret"))
        }
        #expect(setup.notice == "Saved the OpenRouter key.")
    }

    @Test func aPricierDefaultAsksFirst() async {
        let http = ScriptedHTTP { _ in
            (200, #"{"ok":false,"confirm_required":true,"confirm_message":"Opus costs 5× more."}"#)
        }
        let setup = setup(http)
        let choice = ModelSetup.Choice(provider: "anthropic", providerName: "Anthropic", model: "claude-opus-5-5")
        #expect(await setup.setDefault(choice) == .needsConfirmation("Opus costs 5× more."))
        #expect(setup.current == nil)
    }

    @Test func aMissingProviderOffersSettingUpAModel() throws {
        var state = ThreadState()
        state.sendLocally("Hello")
        state.apply(GatewayEvent(type: "message.start", sessionID: "s1", seq: nil, payload: [:]))
        state.apply(
            GatewayEvent(
                type: "message.complete", sessionID: "s1", seq: nil,
                payload: [
                    "status": "error", "error": "No provider configured",
                    "error_surface": ["layer": "provider", "code": "invalid_provider", "retryable": false],
                ]))
        let failure = try #require(state.failure)
        #expect(failure.reason == .noModel)
        #expect(failure.action() == .setUpModel)
        #expect(failure.title() == "Hermes has no model it can use.")
    }
}
