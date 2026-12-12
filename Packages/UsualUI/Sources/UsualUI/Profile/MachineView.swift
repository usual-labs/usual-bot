import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// What the Bot runs on: its profile and model, and the gateway.
struct MachineView: View {
    let details: AgentDetails?
    let gateway: GatewayAddress
    let link: AppModel.Link
    let gatewayDetails: GatewayDetails?
    /// The skills the Bot can use, as the panel's Skills row counts them. The roster's own count
    /// is only the profile's skills folder: 0 for a Bot using 39.
    let skillsOn: Int?
    let load: () async -> Void
    /// The Bot and its computer, for a still of its screen; `nil` without one.
    var computer: (contact: Contact, screen: BotScreen)? = nil
    var top: AnyView?

    var body: some View {
        ProfileForm(top: top) {
            if let computer { ComputerSection(contact: computer.contact, screen: computer.screen) }
            Section {
                row("Profile", details?.profile)
                row("Model", details?.model)
                row("Provider", details?.provider)
                row("Skills", skillsOn.map { String($0) })
            } header: {
                ProfileSectionHeader("Bot")
            }
            Section {
                row("Address", gateway.displayName)
                row("Version", gatewayDetails?.version)
                row("Status", statusText)
                row("Signed in as", gatewayDetails?.account)
            } header: {
                ProfileSectionHeader("Gateway")
            }
            #if os(macOS)
                if let settings = Self.hermesSettings {
                    Section {
                        Button("Open Hermes for advanced settings") { NSWorkspace.shared.open(settings) }
                            .buttonStyle(.clickable(.bordered))
                    } footer: {
                        // hermes://open/settings names no gateway or profile.
                        Text("Hermes opens on the gateway it's signed in to, which may not be this one.")
                    }
                }
            #endif
        }
        .task { await load() }
        // Whether the Bot has a computer, and the gateway a still of it.
        .task(id: computer?.contact.id) {
            guard let screen = computer?.screen, screen.status == nil || screen.offersStill == nil else { return }
            await screen.refreshWithStill()
        }
    }

    private var statusText: String {
        switch link {
        case .connecting: return String(localized: "Connecting…")
        case .offline: return String(localized: "Offline")
        case .online:
            return gatewayDetails?.isHealthy == false
                ? String(localized: "Connected, some parts need attention")
                : String(localized: "Connected")
        }
    }

    @ViewBuilder private func row(_ label: LocalizedStringKey, _ value: String?) -> some View {
        if let value, !value.isEmpty {
            LabeledContent(label) {
                Text(value).textSelection(.enabled)
            }
        }
    }

    #if os(macOS)
        /// The official Hermes app's settings, when it's installed on this Mac.
        private static var hermesSettings: URL? {
            guard let url = URL(string: "hermes://open/settings"),
                NSWorkspace.shared.urlForApplication(toOpen: url) != nil
            else { return nil }
            return url
        }
    #endif
}
