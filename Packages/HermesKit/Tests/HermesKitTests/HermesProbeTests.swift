import Foundation
import Testing

@testable import HermesKit

struct HermesProbeTests {
    private static let status = #"{"version":"0.23.6","auth_required":true,"auth_flows":["password","native_pkce"]}"#

    @Test func plainAddressTriesTheWebappThenTheDashboard() async throws {
        let http = ScriptedHTTP { request in
            request.url?.port == 9119 ? (200, Self.status) : (404, "{}")
        }
        let address = try GatewayAddress(parsing: "100.101.102.103")
        let answer = try #require(await HermesProbe.probe(address, session: http))
        #expect(answer.address.baseURL.absoluteString == "http://100.101.102.103:9119")
        #expect(answer.version == "0.23.6")
        #expect(answer.signInRequired)
        #expect(answer.nativeSignIn)
        let asked = http.requests.map { $0.url?.absoluteString }
        #expect(asked == ["http://100.101.102.103:9120/api/status", "http://100.101.102.103:9119/api/status"])
    }

    @Test func addressWithAPortOrHTTPSIsAskedAsItIs() throws {
        for text in ["100.101.102.103:9121", "https://hermes.example.com"] {
            let address = try GatewayAddress(parsing: text)
            #expect(HermesProbe.candidates(for: address) == [address])
        }
    }

    @Test func jsonWithoutAVersionIsNotHermes() async throws {
        let http = ScriptedHTTP { _ in (200, #"{"ok":true}"#) }
        let address = try GatewayAddress(parsing: "https://hermes.example.com")
        #expect(await HermesProbe.probe(address, session: http) == nil)
    }

    @Test func noSignInMeansTheAppCantConnect() async throws {
        let http = ScriptedHTTP { _ in (200, #"{"version":"0.23.6","auth_required":false,"auth_flows":[]}"#) }
        let address = try GatewayAddress(parsing: "127.0.0.1")
        let answer = try #require(await HermesProbe.probe(address, session: http))
        #expect(!answer.signInRequired)
        #expect(!FoundHermes(name: "This Mac", answer: answer).canSignIn)
    }

    @Test func findListsTheMachinesThatAnswerByName() async {
        let http = ScriptedHTTP { request in
            switch request.url?.host {
            case "100.101.102.103", "home-server.example.ts.net": (200, Self.status)
            default: throw URLError(.cannotConnectToHost)
            }
        }
        let found = await HermesProbe.find(
            on: [
                .init(name: "mac-mini", host: "100.101.102.103"),
                .init(name: "printer", host: "100.101.102.105"),
                .init(name: "home-server", host: "100.101.102.104", dnsName: "home-server.example.ts.net."),
            ], session: http, limit: 2)
        #expect(found.map(\.name) == ["home-server", "mac-mini"])
        #expect(found.first?.address.baseURL.absoluteString == "https://home-server.example.ts.net")
    }

    @Test(arguments: [
        ("http://127.0.0.1:9120", GatewayReach.thisMachineOnly),
        ("http://localhost:9119", .thisMachineOnly),
        ("http://100.101.102.103:9120", .tailnet),
        ("https://mac-mini.example.ts.net", .tailnet),
        ("http://192.168.1.20:9120", .localNetwork),
        ("https://hermes.example.com", .internet),
    ])
    func reach(address: String, expected: GatewayReach) throws {
        let reach = GatewayReach(try GatewayAddress(parsing: address))
        #expect(reach == expected)
        #expect(reach.reachesOtherDevices == (expected != .thisMachineOnly))
    }
}
