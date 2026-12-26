import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// Hermes Cloud machines: the list a Hermes signed in to Nous gives, and passes as a sign-in.
@MainActor
struct CloudMachinesTests {
    private let tokens = TokenSet(
        accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
        userID: "u1")

    private func session(_ http: ScriptedHTTP) -> AuthSession {
        AuthSession(gateway: testGateway, tokens: tokens, store: MemoryTokenStore(), http: http)
    }

    private func listing(_ machines: String, extra: String = "") -> String {
        """
        {"portalBaseUrl":"https://portal.example.com","canDisconnect":true,"self":{"machineId":null},
        "accounts":[{"account":{"id":"acct-1","label":"sam"},"machines":[\(machines)],"state":"ready",
        "error":null,"errorCode":null,"listedAt":1765000000000\(extra)}]}
        """
    }

    private let running = """
        {"id":"m1","name":"Studio","status":"RUNNING","dashboardUrl":"https://studio.hermes.example.com",\
        "isSleeping":false,"asleep":false,"self":false,"missing":false}
        """
    private let sleeping = """
        {"id":"m2","name":"Night Shift","status":"RUNNING","dashboardUrl":"https://night.hermes.example.com",\
        "isSleeping":true,"asleep":true,"self":false,"missing":false}
        """
    private let itself = """
        {"id":"m3","name":"This one","status":"RUNNING","dashboardUrl":"https://me.hermes.example.com",\
        "isSleeping":false,"asleep":false,"self":true,"missing":false}
        """

    @Test func listsMachinesWithTheirStateButNotTheHermesAsked() async throws {
        let body = listing([running, sleeping, itself].joined(separator: ","))
        let http = ScriptedHTTP { request in
            #expect(request.httpMethod == "GET")
            #expect(request.url?.path == "/api/cloud/machines")
            return (200, body)
        }
        let auth = session(http)
        let cloud = CloudMachines { auth }
        await cloud.load()

        #expect(cloud.phase == .ready)
        #expect(cloud.machines.map(\.id) == ["m1", "m2"])
        #expect(cloud.machines.map(\.state) == [.running, .asleep])
        #expect(cloud.machines.first?.account == "acct-1")
        #expect(cloud.machines.first?.address?.baseURL.host() == "studio.hermes.example.com")
        // Reading the list is all it does: nothing started, nothing minted.
        #expect(http.requests.count == 1)
    }

    @Test func hiddenWhereHermesHasNoCloudRoutes() async {
        let auth = session(ScriptedHTTP { _ in (404, #"{"detail":"Not Found"}"#) })
        let cloud = CloudMachines { auth }
        await cloud.load()
        #expect(cloud.phase == .hidden)
    }

    @Test func asksForNousSignInWhenHermesIsSignedOut() async {
        let signedOut = session(
            ScriptedHTTP { _ in (200, #"{"portalBaseUrl":"x","accounts":[],"canDisconnect":true,"self":{}}"#) })
        let cloud = CloudMachines { signedOut }
        await cloud.load()
        #expect(cloud.phase == .needsSignIn)

        let refused = listing("").replacingOccurrences(
            of: #""errorCode":null"#, with: #""errorCode":"cloud_scope_required""#)
        let noScope = session(ScriptedHTTP { _ in (200, refused) })
        let scoped = CloudMachines { noScope }
        await scoped.load()
        #expect(scoped.phase == .needsSignIn)
    }

    @Test func aFailedFirstListingSaysWhat() {
        let cloud = CloudMachines { nil }
        let body = try! JSONDecoder().decode(
            JSONValue.self,
            from: Data(
                listing("").replacingOccurrences(of: #""error":null"#, with: #""error":"Nous is down""#).utf8))
        cloud.apply(body)
        #expect(cloud.phase == .failed("Nous is down"))
    }

    @Test func aPassIsAskedForWithTheRefusedOne() async throws {
        let http = ScriptedHTTP { request in
            #expect(request.url?.path == "/api/cloud/agents/m1/token")
            #expect(request.url?.query == "account=acct-1")
            // The route forbids other fields, so the name must stay as Hermes spells it.
            #expect(request.jsonBody == ["rejectedToken": "old-pass"])
            return (200, #"{"access_token":"new-pass","expires_in":240,"scope":"","token_type":"Bearer"}"#)
        }
        // Its 240 s count from when it came, no earlier than this, however long the run took.
        let asked = Date.now
        let pass = try await CloudMachines.pass(
            for: "m1", account: "acct-1", rejected: "old-pass", from: session(http))
        #expect(pass.accessToken == "new-pass")
        #expect(pass.provider == CloudMachines.passProvider)
        #expect(pass.refreshToken.isEmpty)
        #expect(pass.expiresAt >= asked.addingTimeInterval(240))
    }

    @Test func aRefusedPassRenewsThroughTheRenewalNotTheRefreshRoute() async throws {
        let store = MemoryTokenStore()
        let machine = try GatewayAddress(parsing: "https://studio.hermes.example.com")
        let pass = TokenSet(
            accessToken: "p0", refreshToken: "", expiresAt: .now.addingTimeInterval(240),
            provider: CloudMachines.passProvider, userID: "")
        let http = ScriptedHTTP { request in
            #expect(request.url?.path == "/api/skills")
            let bearer = request.value(forHTTPHeaderField: "Authorization")
            return bearer == "Bearer p0" ? (401, "{}") : (200, "[]")
        }
        let asked = Mutex<[String]>([])
        let auth = AuthSession(
            gateway: machine, tokens: pass, store: store, http: http,
            renewal: { current in
                asked.withLock { $0.append(current) }
                return TokenSet(
                    accessToken: "p1", refreshToken: "", expiresAt: .now.addingTimeInterval(240),
                    provider: CloudMachines.passProvider, userID: "")
            })

        _ = try await auth.json(JSONValue.self, path: "/api/skills")
        #expect(asked.withLock { $0 } == ["p0"])
        #expect(try store.load(for: machine)?.accessToken == "p1")
        #expect(!http.requests.contains { $0.url?.path == "/auth/native/refresh" })
    }

    @Test func aPassWhoseHermesIsGoneMeansSignInAgain() async throws {
        let store = MemoryTokenStore()
        let machine = try GatewayAddress(parsing: "https://studio.hermes.example.com")
        let model = AppModel(
            tokenStore: store, http: ScriptedHTTP { _ in (401, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.gatewayList.keepsNames = false
        model.gateways = [
            SavedGateway(address: machine, cloud: CloudLink(home: "gone", machine: "m1", account: "acct-1"))
        ]
        let expired = TokenSet(
            accessToken: "p0", refreshToken: "", expiresAt: .now.addingTimeInterval(-1),
            provider: CloudMachines.passProvider, userID: "")
        let auth = model.authSession(for: machine, tokens: expired)
        await #expect(throws: GatewayError.signInRequired) { try await auth.accessToken() }
    }

    @Test func addingAtTheLimitSaysSoAndStartsNothing() async throws {
        let store = MemoryTokenStore()
        let other = try GatewayAddress(parsing: "https://hermes.example.com")
        try store.save(tokens, for: testGateway)
        try store.save(tokens, for: other)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let http = ScriptedHTTP { _ in (200, "{}") }
        let model = AppModel(
            tokenStore: store, http: http, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.gatewayList.keepsNames = false
        model.gateways.append(SavedGateway(address: other))
        model.setForeground(false)
        await model.restore()

        let asleep = CloudMachine(
            id: "m2", name: "Night Shift", account: "acct-1",
            address: try GatewayAddress(parsing: "https://night.hermes.example.com"), state: .asleep)
        await model.addCloudMachine(asleep)

        #expect(model.cloudMachines.problem == "Two gateways at most. Sign out of one first.")
        #expect(!http.requests.contains { $0.url?.path.hasPrefix("/api/cloud/agents") == true })
        #expect(model.gateways.count == 2)
    }
}
