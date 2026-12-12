import Foundation

/// Per-tool switches, through Hermes 1.0's `PUT /api/mcp/servers/{name}/tools`. The change is saved
/// to the server's `tools` setting (a plugin's server keeps it under `plugins.mcp_tools`) and, like
/// the app's own switch, reaches running chats when they're applied.
extension MCPServerList {
    /// A server name no one has, so the check below finds the route without changing anything.
    nonisolated static let routeCheckName = "usual-bot-route-check-0"

    /// Finds out once whether the gateway has the tools route. It asks the route about a server
    /// that doesn't exist: Hermes 1.0 answers 404 naming it and saves nothing; an older gateway
    /// has no such route and answers 404 or 405 without the name.
    public func checkToolSwitches() async {
        guard canSwitchTools == nil, let auth = auth() else { return }
        struct Probe: Encodable, Sendable { let profile: String }
        do {
            _ = try await auth.json(
                Reply.self, path: path("/api/mcp/servers/\(Self.routeCheckName)/tools"), method: "PUT",
                body: Probe(profile: profile))
            canSwitchTools = true
        } catch GatewayError.http(status: 404, let message) {
            canSwitchTools = message?.contains(Self.routeCheckName) == true
        } catch GatewayError.http(status: 405, _) {
            canSwitchTools = false
        } catch {
            // Offline, signed out or a server error says nothing about the route; ask again next time.
        }
    }

    /// Whether a server's tools can be switched here.
    public func switchesTools(of server: MCPServer) -> Bool {
        canSwitchTools == true && server.isReachableByName
    }

    /// Turns one of a server's tools on or off. The switch moves at once and moves back if the
    /// gateway refuses.
    public func setTool(_ tool: String, on: Bool, for server: MCPServer) async {
        guard switchesTools(of: server), let index = servers.firstIndex(where: { $0.id == server.id }),
            let auth = auth()
        else { return }
        clearMessages()
        let before = servers[index].toolFilter
        let after = (before ?? MCPToolFilter()).switching(tool, on: on)
        servers[index].toolFilter = after
        struct Update: Encodable, Sendable {
            let include: [String]?
            let exclude: [String]
            let profile: String
        }
        do {
            _ = try await auth.json(
                Reply.self, path: path("/api/mcp/servers/\(Self.escape(server.name))/tools"), method: "PUT",
                body: Update(include: after.include, exclude: after.exclude, profile: profile))
            needsApply = true
        } catch {
            if let current = servers.firstIndex(where: { $0.id == server.id }) {
                servers[current].toolFilter = before
            }
            problem =
                on
                ? String(localized: "Couldn't turn on “\(tool)”: \(AppModel.describe(error))")
                : String(localized: "Couldn't turn off “\(tool)”: \(AppModel.describe(error))")
        }
    }
}
