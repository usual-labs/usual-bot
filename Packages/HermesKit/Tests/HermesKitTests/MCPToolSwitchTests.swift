import Foundation
import Testing

@testable import HermesKit

/// Hermes 1.0's Apps: no catalog, per-tool switches, and tool annotations.
@MainActor
struct MCPToolSwitchTests {
    private nonisolated static let listing = """
        {"servers":[\
        {"name":"github","transport":"stdio","command":"npx","args":[],"env":{},"auth":null,"enabled":true,\
        "tools":{"exclude":["create_*"],"prompts":false},"source":"config","plugin":null},\
        {"name":"notes","transport":"http","url":"https://notes.example.com/mcp","args":[],"env":{},\
        "enabled":true,"tools":{"include":[]},"source":"config","plugin":null},\
        {"name":"acme/files","transport":"stdio","command":"files-mcp","args":[],"env":{},"enabled":true,\
        "tools":null,"source":"plugin","plugin":"acme"}]}
        """

    private func loaded(_ handler: @escaping ScriptedHTTP.Handler) async -> (MCPServerList, ScriptedHTTP) {
        let http = ScriptedHTTP { request in
            if request.httpMethod == "GET", request.url?.path == "/api/mcp/servers" { return (200, Self.listing) }
            return try await handler(request)
        }
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        let apps = MCPServerList(profile: "default", auth: { auth }, pollInterval: .zero)
        await apps.refresh()
        return (apps, http)
    }

    @Test func anEmptyCatalogMeansHermesDroppedIt() async {
        let (apps, _) = await loaded { _ in (200, #"{"entries":[],"diagnostics":[]}"#) }
        await apps.loadCatalog()
        #expect(apps.catalogRemoved)
    }

    @Test func aGoneInstallSwitchesToCustom() async {
        let (apps, _) = await loaded { _ in
            (410, #"{"detail":"The MCP catalog was removed. Add the server with `hermes mcp add`."}"#)
        }
        let entry = MCPCatalogEntry(name: "brave-search", description: "")
        #expect(await !apps.install(entry, values: [:]))
        #expect(apps.catalogRemoved)
        #expect(apps.problem == "Hermes no longer has a catalog. Add “brave-search” under Custom.")
    }

    @Test func readsTheToolFilterWithGlobs() async {
        let (apps, _) = await loaded { _ in (500, "{}") }
        let github = apps.servers[0]
        #expect(!github.isToolOn("create_issue"))
        #expect(github.isToolOn("search_issues"))
        // An empty include list lets nothing through.
        #expect(!apps.servers[1].isToolOn("search"))
        #expect(apps.servers[2].isToolOn("anything"))
    }

    @Test func switchingKeepsTheFiltersKind() {
        let exclude = MCPToolFilter(exclude: ["create_*", "delete"])
        #expect(exclude.switching("create_issue", on: true) == MCPToolFilter(exclude: ["delete"]))
        #expect(exclude.switching("list", on: false) == MCPToolFilter(exclude: ["create_*", "delete", "list"]))
        let include = MCPToolFilter(include: ["read"])
        #expect(include.switching("read", on: false) == MCPToolFilter(include: []))
        #expect(include.switching("write", on: true) == MCPToolFilter(include: ["read", "write"]))
    }

    @Test func findsTheToolsRouteWithoutChangingAServer() async throws {
        let (apps, http) = await loaded { _ in
            (404, #"{"detail":"Server 'usual-bot-route-check-0' not found"}"#)
        }
        await apps.checkToolSwitches()
        #expect(apps.canSwitchTools == true)
        let probe = try #require(http.requests.last)
        #expect(probe.httpMethod == "PUT")
        #expect(probe.url?.path == "/api/mcp/servers/usual-bot-route-check-0/tools")
        #expect(probe.jsonBody == ["profile": "default"])
        // A plugin's server named with "/" can't reach the route.
        #expect(apps.switchesTools(of: apps.servers[0]))
        #expect(!apps.switchesTools(of: apps.servers[2]))
    }

    @Test func anOlderGatewayHasNoToolSwitches() async {
        for (status, reply) in [(405, #"{"detail":"Method Not Allowed"}"#), (404, #"{"detail":"Not Found"}"#)] {
            let (apps, _) = await loaded { _ in (status, reply) }
            await apps.checkToolSwitches()
            #expect(apps.canSwitchTools == false)
            #expect(!apps.switchesTools(of: apps.servers[0]))
        }
    }

    @Test func switchesOneToolAndAsksToApply() async throws {
        let (apps, http) = await loaded { request in
            request.url?.path.contains("route-check") == true
                ? (404, #"{"detail":"Server 'usual-bot-route-check-0' not found"}"#)
                : (200, #"{"ok":true}"#)
        }
        await apps.checkToolSwitches()
        await apps.setTool("create_issue", on: true, for: apps.servers[0])
        let put = try #require(http.requests.last)
        #expect(put.url?.path == "/api/mcp/servers/github/tools")
        #expect(put.jsonBody == ["exclude": [], "profile": "default"])
        #expect(apps.servers[0].isToolOn("create_issue"))
        #expect(apps.needsApply)
    }

    @Test func aRefusedToolSwitchMovesBack() async {
        let (apps, _) = await loaded { request in
            request.url?.path.contains("route-check") == true
                ? (404, #"{"detail":"Server 'usual-bot-route-check-0' not found"}"#)
                : (403, #"{"detail":"MCP tool settings cannot be changed in a managed install"}"#)
        }
        await apps.checkToolSwitches()
        await apps.setTool("search_issues", on: false, for: apps.servers[0])
        #expect(apps.servers[0].isToolOn("search_issues"))
        #expect(!apps.needsApply)
        #expect(
            apps.problem
                == "Couldn't turn off “search_issues”: MCP tool settings cannot be changed in a managed install (HTTP 403)"
        )
    }

    @Test func aSlashedNameIsNotTestedOverARouteThatCantReachIt() async {
        let (apps, http) = await loaded { _ in (200, #"{"ok":true,"tools":[]}"#) }
        await apps.test(apps.servers[2])
        #expect(apps.checks["acme/files"] == .failed("Hermes can't test an app with “/” in its name from here."))
        #expect(http.requests.count == 1)
    }

    @Test func toolsSayWhatTheyDoFromTheirAnnotations() async throws {
        let reply = """
            {"ok":true,"tools":[\
            {"name":"read","description":"Read","annotations":{"readOnlyHint":true}},\
            {"name":"wipe","description":"Wipe","annotations":{"destructiveHint":true}},\
            {"name":"plain","description":"Plain"}]}
            """
        let (apps, _) = await loaded { _ in (200, reply) }
        await apps.test(apps.servers[0])
        guard case .passed(let tools) = apps.checks["github"] else {
            Issue.record("The test didn't pass")
            return
        }
        #expect(tools.map(\.effect) == [.readsOnly, .changesThings, nil])
    }

    @Test func theDemoHasAToolOffAndLabels() async throws {
        let apps = MCPServerList.demo(gateway: testGateway)
        await apps.refresh()
        await apps.checkToolSwitches()
        #expect(apps.canSwitchTools == true)
        let github = try #require(apps.servers.first { $0.name == "github" })
        #expect(!github.isToolOn("create_issue"))
        await apps.test(github)
        guard case .passed(let tools) = apps.checks["github"] else {
            Issue.record("The demo's test didn't pass")
            return
        }
        #expect(tools.first { $0.name == "create_issue" }?.effect == .changesThings)
        await apps.setTool("create_issue", on: true, for: github)
        #expect(apps.problem == nil)
        await apps.refresh()
        #expect(apps.servers.first { $0.name == "github" }?.isToolOn("create_issue") == true)
    }
}
