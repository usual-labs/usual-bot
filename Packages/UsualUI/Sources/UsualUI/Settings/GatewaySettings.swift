import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// Settings › Gateway: the gateway's name and one line about it, what works, what's worth doing
/// (each with one button), then this device's connection to it. Other features add their entries
/// below the checkup, each in a section of its own.
struct GatewaySettings: View {
    let model: AppModel
    /// The app's own connection settings, such as iPhone's built-in Tailscale.
    let connectionControls: AnyView?

    @State private var confirmsSignOut = false
    #if os(macOS)
        @State private var showsSetupCode = false
        /// The Model page, in place of this one: the Mac's settings pane has no navigation stack.
        @State private var showsModel = false
        /// Messaging apps, in place of this page too.
        @State private var showsMessaging = false
    #endif

    var body: some View {
        #if os(macOS)
            if showsModel, model.isSignedIn {
                Section {
                    Button("Gateway", systemImage: "chevron.left") { showsModel = false }
                        .buttonStyle(.clickable(.borderless))
                }
                ModelSections(setup: model.modelSetup, isOnline: model.isOnline)
            } else if showsMessaging, model.isSignedIn {
                MessagingAppsSections(model: model) { showsMessaging = false }
            } else {
                page
            }
        #else
            page
        #endif
    }

    @ViewBuilder private var page: some View {
        if case .signedIn(let gateway) = model.session {
            checkup
            // What powers Hermes: one row, its page behind it.
            ModelSettingsEntry(setup: model.modelSetup, isOnline: model.isOnline) {
                #if os(macOS)
                    showsModel = true
                #endif
            }
            // Telegram, WhatsApp and the rest, and who asks to message the Bots there.
            MessagingAppsEntry(model: model) {
                #if os(macOS)
                    showsMessaging = true
                #endif
            }
            AskHermesSection(model: model)
            BringOverSection(model: model)
            // The Hermes Cloud machines this Hermes lists, when it's signed in to Nous.
            CloudMachinesSection(model: model)
            gatewayRows(gateway)
        } else {
            Section { Text("You're not connected to a gateway. Sign in from the main window.") }
        }
    }

    // MARK: - The checkup

    @ViewBuilder private var checkup: some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                Text(model.activeGateway?.displayName ?? "")
                    .scaledFont(size: 20, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                if let summary { Text(summary).foregroundStyle(Theme.secondaryInk) }
            }
            .padding(.vertical, 4)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
        }
        .task(id: model.activeGateway?.id) {
            await model.loadGatewayDetails()
            if !model.checkup.hasChecked { await model.checkup.refresh() }
        }
        if !model.link.isOnline {
            Section {
                Text("Checks again when you're back online.").foregroundStyle(Theme.secondaryInk)
            } header: {
                Text("Worth doing")
            }
        } else if !model.checkup.hasChecked {
            Section {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Checking Hermes…").foregroundStyle(Theme.secondaryInk)
                }
            }
        } else {
            working
            let rows = model.worthDoing
            if !rows.isEmpty {
                Section {
                    ForEach(rows) { WorthDoingRow(model: model, row: $0) }
                } header: {
                    Text("Worth doing")
                }
            }
        }
    }

    /// "Hermes 0.23.6 · 5 Bots · Tailscale": what's known of it.
    private var summary: String? {
        let bots = model.contacts.count { $0.kind == .agent }
        let parts = [
            model.gatewayDetails?.version.map { String(localized: "Hermes \($0)") },
            // Through `AttributedString`, which inflects; `String(localized:)` doesn't.
            model.contacts.isEmpty
                ? nil : String(AttributedString(localized: "^[\(bots) Bot](inflect: true)").characters),
            routeName,
        ]
        let line = parts.compactMap(\.self).joined(separator: " · ")
        return line.isEmpty ? nil : line
    }

    private var routeName: String? {
        switch model.gatewayReach {
        case .tailnet: String(localized: "Tailscale")
        case .thisMachineOnly: String(localized: "This Mac")
        case .localNetwork: String(localized: "Your network")
        case .internet: String(localized: "Internet")
        case nil: nil
        }
    }

    @ViewBuilder private var working: some View {
        // The Model row stands for it where Hermes has the Model page's routes.
        let modelLabel = model.modelSetup.phase == .unsupported ? model.checkup.mainModel?.label : nil
        let reaches = reachesOtherDevices
        if modelLabel != nil || reaches {
            Section {
                if let modelLabel { LabeledContent("Model", value: modelLabel) }
                if reaches, let route = reachRoute { LabeledContent("iPhone can connect", value: route) }
            } header: {
                Text("Working")
            }
        }
    }

    /// The Mac's row: on iPhone, being connected says it already.
    private var reachesOtherDevices: Bool {
        #if os(macOS)
            model.gatewayReach?.reachesOtherDevices == true
        #else
            false
        #endif
    }

    private var reachRoute: String? {
        switch model.gatewayReach {
        case .tailnet: String(localized: "Over Tailscale")
        case .localNetwork: String(localized: "Over your network")
        case .internet: String(localized: "Over the internet")
        case .thisMachineOnly, nil: nil
        }
    }

    // MARK: - This device and the gateway

    @ViewBuilder private func gatewayRows(_ gateway: GatewayAddress) -> some View {
        #if os(macOS)
            // On iPhone these are at the top of Settings.
            Section {
                ForEach(model.gateways) { saved in
                    LabeledContent {
                        if saved.id == model.activeGateway?.id {
                            Text("In use")
                        } else {
                            Button("Switch") { model.switchTo(saved.id) }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Text(saved.displayName)
                            if model.gatewaysWithNews.contains(saved.id) {
                                NewsDot()
                                Text("New notifications").foregroundStyle(Theme.secondaryInk)
                            }
                        }
                    }
                }
                Button("Add Gateway…") { model.addGateway() }
                    .disabled(!model.canAddGateway)
            } header: {
                Text("Gateways")
            } footer: {
                if !model.canAddGateway { Text("Usual Bot connects to two gateways at most.") }
            }
        #endif
        Section {
            if let saved = model.activeGateway {
                LabeledContent("Name") {
                    TextField("Name", text: name(of: saved), prompt: Text(saved.address.displayName))
                        .labelsHidden()
                        .multilineTextAlignment(.trailing)
                        .textInputTint()
                }
                Toggle("Notifications", isOn: notifies(saved))
                if model.pushPluginNeedsUpdate {
                    Text("Update the Usual Bot plugin on this gateway so its notifications open the right chat.")
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
            LabeledContent("Address") {
                Text(gateway.baseURL.absoluteString).textSelection(.enabled)
            }
            #if os(macOS)
                // The address (and name) as a code, so the iPhone needn't type it.
                Button("Add iPhone…") { showsSetupCode = true }
                    .sheet(isPresented: $showsSetupCode) {
                        AddPhoneSheet(model: model, done: { showsSetupCode = false })
                    }
            #endif
            LabeledContent("Status", value: Self.status(of: model))
            if !model.link.isOnline, let code = model.linkCode { ErrorCodeLine(code: code) }
            if let account = model.gatewayDetails?.account {
                LabeledContent("Signed in as", value: account)
            }
            if let home = cloudHomeName {
                // A Hermes Cloud machine: its passes come from that gateway's Nous sign-in.
                LabeledContent("Signed in through", value: home)
            }
            #if os(macOS)
                if let url = URL(string: "hermes://open/settings"),
                    NSWorkspace.shared.urlForApplication(toOpen: url) != nil
                {
                    Link("Open Hermes for advanced settings", destination: url)
                }
            #endif
        } header: {
            Text("Connection")
        } footer: {
            if model.gateways.count > 1 { Text("Its name and notifications are for this device only.") }
        }
        if let connectionControls { connectionControls }
        Section {
            Button("Sign Out…", role: .destructive) { confirmsSignOut = true }
                .signOutConfirmation(
                    isPresented: $confirmsSignOut, name: model.activeGateway?.displayName ?? gateway.displayName,
                    signOut: model.signOut)
        } footer: {
            SignOutNote()
        }
    }

    /// The gateway that hands out the Hermes Cloud machine's passes, when the one in use is one.
    private var cloudHomeName: String? {
        guard let link = model.activeGateway?.cloud else { return nil }
        return model.gateways.first { $0.id == link.home }?.displayName
    }

    private func name(of gateway: SavedGateway) -> Binding<String> {
        Binding(get: { model.activeGateway?.name ?? "" }, set: { model.rename(gateway.id, to: $0) })
    }

    private func notifies(_ gateway: SavedGateway) -> Binding<Bool> {
        Binding(
            get: { model.activeGateway?.notifies ?? true },
            set: { on in Task { await model.setNotifications(on) } })
    }

    /// Whether the gateway is reachable, in words: Settings' Status row and iPhone's gateway card.
    static func status(of model: AppModel) -> String {
        switch model.link {
        case .connecting: String(localized: "Connecting…")
        case .offline(let reason): String(localized: "Offline, retrying…") + " " + reason
        case .online:
            model.gatewayDetails?.isHealthy == false
                ? String(localized: "Connected, some parts need attention") : String(localized: "Connected")
        }
    }
}
