import Foundation
import Testing

@testable import HermesKit

@MainActor
struct LocalHermesTests {
    @Test func findsTheWebappWithSignInFirst() async throws {
        let http = ScriptedHTTP { request in
            #expect(request.url?.path == "/api/status")
            guard request.url?.port == 9120 else { throw URLError(.cannotConnectToHost) }
            return (200, #"{"version": "0.23.6", "auth_required": true, "auth_flows": ["cookie", "native_pkce"]}"#)
        }
        let found = try #require(await LocalHermes.find(http: http))
        #expect(found.address == (try GatewayAddress(parsing: "http://127.0.0.1:9120")))
        #expect(found.version == "0.23.6")
        #expect(found.canSignIn)
        // It stopped at the first one that offers sign-in.
        #expect(http.requests.count == 1)
    }

    @Test func aHermesWithoutSignInIsFoundButCanNotSignIn() async throws {
        let http = ScriptedHTTP { request in
            guard request.url?.port == 9119 else { throw URLError(.cannotConnectToHost) }
            return (200, #"{"version": "0.23.6", "auth_required": false, "auth_flows": []}"#)
        }
        let found = try #require(await LocalHermes.find(http: http))
        #expect(found.address.baseURL.port == 9119)
        #expect(!found.canSignIn)
        #expect(http.requests.map(\.url?.port) == [9120, 9119])
    }

    @Test func prefersTheOneThatOffersSignIn() async throws {
        let http = ScriptedHTTP { request in
            request.url?.port == 9120
                ? (200, #"{"version": "0.23.6", "auth_flows": []}"#)
                : (200, #"{"version": "0.23.6", "auth_required": true, "auth_flows": ["native_pkce"]}"#)
        }
        let found = try #require(await LocalHermes.find(http: http))
        #expect(found.address.baseURL.port == 9119)
        #expect(found.canSignIn)
    }

    @Test func nothingAnsweringOrAnotherProgramIsNoHermes() async {
        let closed = ScriptedHTTP { _ in throw URLError(.cannotConnectToHost) }
        #expect(await LocalHermes.find(http: closed) == nil)
        // JSON without a version isn't Hermes's.
        let other = ScriptedHTTP { _ in (200, #"{"status": "ok"}"#) }
        #expect(await LocalHermes.find(http: other) == nil)
    }

    @Test func theFirstRunDemoIsSignedOutAndEntersTheDemoOnSignIn() async throws {
        let model = AppModel.demo(firstRun: true)
        #expect(model.session == .signedOut)
        #expect(model.gateways.isEmpty)
        #expect(model.sidebarContacts.isEmpty)
        // A made-up Hermes on the Welcome screen; Get Hermes keeps looking.
        let local = try #require(await model.lookForLocalHermes())
        #expect(local.canSignIn)
        #expect(await model.lookForLocalHermes(waiting: true) == nil)

        model.signIn(to: local, presenter: NoPresenter())
        #expect(model.session == .signedIn(try GatewayAddress(parsing: "https://hermes.example.com")))
        #expect(model.gateways.count == 2)
        #expect(!model.sidebarContacts.isEmpty)
    }
}

/// A browser sign-in the demo never reaches.
private final class NoPresenter: SignInPresenter {
    func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {}
    func dismiss() {}
}
