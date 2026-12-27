#if os(iOS)
    import Foundation
    import HermesKit
    import Observation
    import SwiftUI
    import Tailnet
    import UIKit
    import UsualUI

    /// The app's own Tailscale device as the app shows it: whether it's on, its state, and the
    /// gateway menu's Tailscale actions. Shows Tailscale's sign-in page when the device needs it.
    @MainActor
    @Observable
    final class BuiltInTailscale {
        /// Gateway traffic goes through the device. Off, it takes the system's network, where a
        /// tailnet gateway needs the Tailscale app's VPN.
        private(set) var isOn: Bool
        private(set) var state = Tailnet.State.stopped
        /// The last Tailscale action that failed, for the menu.
        private(set) var problem: String?
        let tailnet: Tailnet
        @ObservationIgnored private let login = WebAuthSignInPresenter()
        @ObservationIgnored private let defaults: UserDefaults
        /// Each stop holds the app's background time until the node has closed.
        @ObservationIgnored private let backgroundTime: BackgroundTime

        private static let key = "builtInTailscale"

        init(defaults: UserDefaults = .standard, backgroundTime: BackgroundTime = .app) {
            self.defaults = defaults
            self.backgroundTime = backgroundTime
            isOn = defaults.bool(forKey: Self.key)
            tailnet = Tailnet(
                directory: .applicationSupportDirectory.appending(path: "Tailscale", directoryHint: .isDirectory),
                hostName: "usual-bot-iphone", logFile: .cachesDirectory.appending(path: "tailscale.log"))
            Task { [weak self, states = tailnet.states] in
                for await state in states { self?.show(state) }
            }
        }

        /// The session for gateway traffic: through the device while it's on.
        func session() async throws -> URLSession {
            guard isOn else { return .shared }
            return try await tailnet.session()
        }

        /// The connect screen's list of Hermes machines on the tailnet: each online machine is
        /// asked through the device, a few at a time. Looks only while the device is on.
        func finder() -> HermesFinder {
            let tailnet = self.tailnet
            return HermesFinder(place: .tailnet, isAvailable: { [weak self] in self?.isOn ?? false }) {
                // Waits for the node, including a first Tailscale sign-in.
                guard let session = try? await tailnet.session() else { return [] }
                let machines = await tailnet.peers().compactMap { peer in
                    peer.address.map { HermesProbe.Machine(name: peer.name, host: $0, dnsName: peer.dnsName) }
                }
                return await HermesProbe.find(on: machines, session: session)
            }
        }

        /// Turns the device on or off. The gateway connection should reconnect afterwards.
        func setOn(_ on: Bool) {
            isOn = on
            defaults.set(on, forKey: Self.key)
            problem = nil
            if !on { backgroundTime.hold("Tailscale stop") { [tailnet] in await tailnet.stop() } }
        }

        /// Shows Tailscale's sign-in page again, e.g. after it was closed unfinished.
        func signIn() {
            if case .needsLogin(let page) = state { login.present(page, onCancel: {}) }
        }

        /// Removes the device from the tailnet and turns it off.
        func signOut() async {
            do {
                try await tailnet.signOut()
                setOn(false)
            } catch {
                problem = String(localized: "Couldn't sign out: \(error.localizedDescription)")
            }
        }

        /// iOS cuts a suspended app's sockets, so the device stops in the background; the next
        /// gateway request starts it again. Holds the app's background time until the node has
        /// closed, so a caller can end its own hold right after.
        func suspend() {
            backgroundTime.hold("Tailscale stop") { [tailnet] in await tailnet.suspend() }
        }

        private func show(_ state: Tailnet.State) {
            self.state = state
            if case .needsLogin(let page) = state, isOn {
                login.present(page, onCancel: {})
            } else {
                login.dismiss()
            }
        }
    }

    extension BackgroundTime {
        /// The app's own: `UIApplication`'s background tasks.
        static let app = BackgroundTime(
            begin: { name, expired in
                UIApplication.shared.beginBackgroundTask(withName: name) {
                    MainActor.assumeIsolated { expired() }
                }.rawValue
            },
            end: { UIApplication.shared.endBackgroundTask(UIBackgroundTaskIdentifier(rawValue: $0)) })
    }

    /// The connect screen's switch, so a tailnet gateway's first sign-in works without the VPN.
    struct TailscaleConnectOption: View {
        let tailscale: BuiltInTailscale

        var body: some View {
            Toggle(isOn: Binding(get: { tailscale.isOn }, set: { tailscale.setOn($0) })) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Built-in Tailscale")
                        .scaledFont(size: 15)
                        .foregroundStyle(Theme.ink)
                    Text("Find Hermes on your tailnet without the Tailscale VPN.")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .toggleStyle(.systemSwitch)
            .padding(.horizontal, 4)
            .padding(.vertical, 4)
        }
    }

    /// The gateway menu's Tailscale section: the switch, the device's state and its actions.
    struct TailscaleMenu: View {
        let tailscale: BuiltInTailscale
        /// Connects to the gateway again after the route to it changed.
        let reconnect: () -> Void

        var body: some View {
            Section("Tailscale") {
                Toggle(
                    isOn: Binding(
                        get: { tailscale.isOn },
                        set: {
                            tailscale.setOn($0)
                            reconnect()
                        })
                ) {
                    Text("Built-in Tailscale")
                    // The switch's grey line, not a row of its own.
                    if !tailscale.isOn {
                        Text("Off: a tailnet gateway needs the Tailscale VPN.")
                    }
                }
                if tailscale.isOn {
                    state
                }
                if let problem = tailscale.problem {
                    Text(problem)
                }
            }
        }

        @ViewBuilder private var state: some View {
            switch tailscale.state {
            case .stopped, .starting:
                Text("Starting…")
            case .needsLogin:
                Button("Sign In to Tailscale", action: tailscale.signIn)
            case .running(let device):
                Text("Connected as \(device.name)\(device.address.map { " (\($0))" } ?? "")")
                Button("Sign Out of Tailscale", role: .destructive) {
                    Task {
                        await tailscale.signOut()
                        reconnect()
                    }
                }
            case .failed(let reason):
                Text("Couldn't start: \(reason)")
            }
        }
    }
#endif
