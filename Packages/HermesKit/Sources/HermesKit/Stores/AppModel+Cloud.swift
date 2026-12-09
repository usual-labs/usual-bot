import Foundation

/// Hermes Cloud machines: a Hermes signed in to Nous lists them, starts one and hands out passes
/// for it (`hermes_cli/cloud_agents`). The app adds one as a gateway signed in with a pass, as
/// Hermes Desktop does, and asks that Hermes for a new pass when one runs out or is refused.
extension AppModel {
    /// The Hermes whose Cloud machines show: the gateway in use, or the one Add Gateway left.
    public var cloudHomeGateway: SavedGateway? {
        if let id = returnGatewayID { return gateways.first { $0.id == id } }
        return isSignedIn ? activeGateway : nil
    }

    /// A sign-in to `cloudHomeGateway`: the one in use, or one made from its saved sign-in while
    /// Add Gateway shows.
    func cloudHome() async -> AuthSession? {
        guard let home = cloudHomeGateway else { return nil }
        if returnGatewayID == nil { return auth?.gateway == home.address ? auth : nil }
        if let held = cloudMachines.borrowed, held.gateway == home.address { return held }
        let store = tokenStore
        let address = home.address
        guard let tokens = await Task.detached(operation: { try? store.load(for: address) }).value,
            cloudHomeGateway?.id == home.id
        else { return nil }
        let session = authSession(for: address, tokens: tokens)
        cloudMachines.borrowed = session
        return session
    }

    /// Whether `machine` is already one of this device's gateways.
    public func savedGateway(for machine: CloudMachine) -> SavedGateway? {
        guard let address = machine.address else { return nil }
        return gateways.first { $0.address == address }
    }

    /// Adds `machine` as a gateway and switches to it, starting it first if it's asleep. Ask
    /// before calling this for one that's asleep: starting it runs on the Hermes Cloud plan.
    public func addCloudMachine(_ machine: CloudMachine) async {
        cloudMachines.problem = nil
        guard cloudMachines.adding == nil, let home = cloudHomeGateway else { return }
        if let saved = savedGateway(for: machine) { return switchTo(saved.id) }
        guard canAddCloudMachine else {
            cloudMachines.problem = GatewayListError.full.errorDescription
            return
        }
        do {
            var machine = machine
            if machine.state != .running {
                #if DEBUG
                    if isDemo {
                        machine = try await cloudMachines.startDemo(machine)
                    } else {
                        machine = try await cloudMachines.start(machine)
                    }
                #else
                    machine = try await cloudMachines.start(machine)
                #endif
            }
            #if DEBUG
                if isDemo { throw CloudDemoError() }
            #endif
            guard let address = machine.address else { throw CloudStartError.tookTooLong(machine.name) }
            cloudMachines.setAdding(.connecting, for: machine.id)
            guard let asked = await cloudHome() else { throw GatewayError.disconnected }
            let tokens = try await CloudMachines.pass(
                for: machine.id, account: machine.account, rejected: nil, from: asked)
            // Checked again: the list could have changed while it started.
            if let saved = gateways.first(where: { $0.address == address }) {
                cloudMachines.setAdding(nil, for: machine.id)
                return switchTo(saved.id)
            }
            guard canAddCloudMachine, cloudHomeGateway?.id == home.id else { throw GatewayListError.full }
            try? tokenStore.save(tokens, for: address)
            let added = SavedGateway(
                address: address, name: machine.name,
                cloud: CloudLink(home: home.id, machine: machine.id, account: machine.account))
            cloudMachines.setAdding(nil, for: machine.id)
            enter(added, tokens: tokens)
        } catch {
            cloudMachines.setAdding(nil, for: machine.id)
            if (error as? GatewayError) != .cancelled, !(error is CancellationError) {
                cloudMachines.problem = Self.describe(error)
            }
        }
    }

    /// Room for one more gateway. Add Gateway already left one, so it's counted as in the list.
    public var canAddCloudMachine: Bool { gateways.count < Self.gatewayLimit }

    /// Switches to `added`, a new gateway this device now holds a sign-in for.
    private func enter(_ added: SavedGateway, tokens: TokenSet) {
        if returnGatewayID == nil { leave(forgetting: false) } else { signInTask?.cancel() }
        gateways.append(added)
        gatewayList.save(gateways)
        gatewayList.activeAddress = added.address
        returnGatewayID = nil
        problem = nil
        gatewayInput = added.address.baseURL.absoluteString
        forgetRemembered()
        loadCache(for: added.address)
        begin(authSession(for: added.address, tokens: tokens))
        offerYoureIn(added)
    }

    /// The session for a saved sign-in. A Cloud machine's pass renews through the Hermes that
    /// listed it; anything else renews with its refresh token.
    func authSession(for gateway: GatewayAddress, tokens: TokenSet) -> AuthSession {
        guard tokens.provider == CloudMachines.passProvider else {
            return AuthSession(gateway: gateway, tokens: tokens, store: tokenStore, http: http)
        }
        let link = gateways.first { $0.address == gateway }?.cloud
        let home = link.flatMap { link in gateways.first { $0.id == link.home }?.address }
        let store = tokenStore
        let http = http
        let renewal: AuthSession.Renewal = { current in
            guard let link, let home, let homeTokens = try? store.load(for: home) else {
                // The Hermes that handed out its passes was signed out on this device.
                throw GatewayError.signInRequired
            }
            let asked = AuthSession(gateway: home, tokens: homeTokens, store: store, http: http)
            do {
                return try await CloudMachines.pass(
                    for: link.machine, account: link.account, rejected: current, from: asked)
            } catch GatewayError.http(let status, _) where [403, 404, 409].contains(status) {
                // Signed out of Nous there, or the machine is gone from its list: a new pass
                // won't come, so this one is signed out too.
                throw GatewayError.signInRequired
            }
        }
        return AuthSession(gateway: gateway, tokens: tokens, store: tokenStore, http: http, renewal: renewal)
    }

    /// The gateway in use is a Hermes Cloud machine, which a background connection would wake.
    var activeIsCloudMachine: Bool { activeGateway?.cloud != nil }
}

/// The demo's machines are made up: Add stops after Start, as signing in does in the demo.
struct CloudDemoError: LocalizedError {
    var errorDescription: String? { String(localized: "The demo doesn't connect to Hermes.") }
}
