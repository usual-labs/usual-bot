import Foundation

extension AppModel {
    /// What the gateway in use says about itself without a sign-in, such as whether it asks for
    /// one: for Add iPhone. `nil` when it didn't answer.
    public func probeActiveGateway() async -> HermesProbe.Answer? {
        guard let address = activeGateway?.address else { return nil }
        #if DEBUG
            // The demo never contacts anything.
            if isDemo {
                return HermesProbe.Answer(address: address, version: "0.23.6", signInRequired: true, nativeSignIn: true)
            }
        #endif
        return await HermesProbe.probe(address, session: http)
    }
}

#if DEBUG
    extension AppModel {
        /// `--demo-tailnet`: the connect screen, as Add Gateway shows it, listing two made-up
        /// machines (iPhone) or a made-up Hermes on this Mac. Cancel goes back to the demo's Bots.
        public func showDemoFindHermes() {
            #if os(iOS)
                let place = HermesFinder.Place.tailnet
                let machines = [
                    ("mac-mini", "100.101.102.103", "0.23.6"),
                    ("home-server", "100.101.102.104", "0.23.3"),
                ]
            #else
                let place = HermesFinder.Place.thisMac
                let machines = [(String(localized: "This Mac"), "127.0.0.1", "0.23.6")]
            #endif
            var found: [FoundHermes] = []
            for machine in machines {
                guard let address = try? GatewayAddress(parsing: "http://\(machine.1):9120") else { continue }
                let answer = HermesProbe.Answer(
                    address: address, version: machine.2, signInRequired: true, nativeSignIn: true)
                found.append(FoundHermes(name: machine.0, answer: answer))
            }
            let list = found
            hermesFinder = HermesFinder(place: place) {
                // sleep-ok: looking takes a moment, so "Looking" shows.
                try? await Task.sleep(for: .milliseconds(900))
                return list
            }
            returnGatewayID = activeGateway?.id
            problem = nil
            gatewayInput = ""
            session = .signedOut
        }
    }
#endif
