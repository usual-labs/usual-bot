import HermesKit
import SwiftUI

extension EnvironmentValues {
    /// What powers Hermes, for a failed reply's card to open (`ModelSetupSheet`).
    @Entry var modelSetup: ModelSetup?
}

/// Settings › Gateway's Model row: the default provider and model, and whether it works. Pushes the
/// page on iPhone; on the Mac, whose settings pane has no navigation stack, `open` shows it in place.
/// Hidden on a Hermes without the model routes.
struct ModelSettingsEntry: View {
    let setup: ModelSetup
    let isOnline: Bool
    var open: (() -> Void)?

    var body: some View {
        if setup.phase != .unsupported {
            Section {
                #if os(macOS)
                    Button {
                        open?()
                    } label: {
                        label.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                #else
                    NavigationLink {
                        ModelSettingsPage(setup: setup, isOnline: isOnline)
                    } label: {
                        label
                    }
                #endif
            }
            .task(id: isOnline) { if isOnline { await setup.refresh() } }
        }
    }

    private var label: some View {
        LabeledContent {
            HStack(spacing: 6) {
                if setup.notWorking != nil {
                    Text("Not working").foregroundStyle(Theme.needsYouInk)
                } else if let summary = setup.summary {
                    Text(summary).lineLimit(1)
                }
                #if os(macOS)
                    Image(systemName: "chevron.right").foregroundStyle(.tertiary).accessibilityHidden(true)
                #endif
            }
        } label: {
            Text("Model").foregroundStyle(Theme.ink)
        }
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Choose what powers Hermes, sign in and add keys"))
    }
}

/// The Model page on its own, pushed from Settings on iPhone.
struct ModelSettingsPage: View {
    let setup: ModelSetup
    let isOnline: Bool

    var body: some View {
        Form { ModelSections(setup: setup, isOnline: isOnline) }
            .formStyle(.grouped)
            .navigationTitle("Model")
    }
}

/// The Model page over a chat, from a reply that failed for want of a working provider.
struct ModelSetupSheet: View {
    let setup: ModelSetup
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm(title: Text("Model"), action: SheetAction(title: "Done") { dismiss() }) {
            Form { ModelSections(setup: setup, isOnline: isOnline) }
                .formStyle(.grouped)
        }
        #if os(macOS)
            .zoomedFrame(width: 480, height: 560)
        #endif
    }
}

/// What powers Hermes: whether it works, the default model, accounts, keys and your own servers.
struct ModelSections: View {
    let setup: ModelSetup
    let isOnline: Bool

    var body: some View {
        Group {
            switch setup.phase {
            case .loading:
                Section { ProfileLoading() }
            case .unsupported:
                Section {
                    Text("This Hermes can't change its model from here. Update Hermes to add it.")
                        .foregroundStyle(Theme.secondaryInk)
                }
            case .failed(let message):
                Section { ProfileFailure(message: message) { await setup.refresh() } }
            case .ready:
                status
                FreeModelSection(setup: setup, isOnline: isOnline)
                DefaultModelSection(setup: setup, isOnline: isOnline)
                if let accounts = setup.accounts?.filter(\.isShown), !accounts.isEmpty {
                    AccountsSection(setup: setup, accounts: accounts, isOnline: isOnline)
                }
                if let keys = setup.keys, !keys.isEmpty {
                    KeysSection(setup: setup, keys: keys, isOnline: isOnline)
                }
                if let endpoints = setup.endpoints, !endpoints.isEmpty {
                    EndpointsSection(endpoints: endpoints)
                }
            }
        }
        .task(id: isOnline) { if isOnline { await setup.refresh() } }
    }

    private var nextStep: LocalizedStringKey {
        setup.freeModel != nil && !setup.usesFreeModel
            ? "Use the free model, sign in or add a key below."
            : "Sign in, add a key or choose another model below."
    }

    /// Whether Hermes can reply, the last change, and being offline.
    @ViewBuilder private var status: some View {
        if setup.notWorking != nil || setup.problem != nil || setup.notice != nil || !isOnline {
            Section {
                if let reason = setup.notWorking {
                    VStack(alignment: .leading, spacing: 4) {
                        Label {
                            Text("Hermes can't reply").foregroundStyle(Theme.ink)
                        } icon: {
                            Image(systemName: "exclamationmark.triangle").foregroundStyle(Theme.needsYouInk)
                        }
                        .font(.headline)
                        Text(reason).foregroundStyle(Theme.secondaryInk).fixedSize(horizontal: false, vertical: true)
                        Text(nextStep).foregroundStyle(Theme.ink)
                    }
                    .accessibilityElement(children: .combine)
                }
                if let problem = setup.problem {
                    Text(problem).foregroundStyle(Theme.needsYouInk).fixedSize(horizontal: false, vertical: true)
                } else if let notice = setup.notice {
                    Label(notice, systemImage: "checkmark").foregroundStyle(Theme.ink)
                }
                if !isOnline {
                    Text("You're offline. You can change this when Hermes is back.")
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
        }
    }
}

/// Your own OpenAI-compatible servers, as Hermes lists them. Adding one stays in Hermes for now.
private struct EndpointsSection: View {
    let endpoints: [ModelSetup.Endpoint]

    var body: some View {
        Section {
            ForEach(endpoints) { endpoint in
                LabeledContent {
                    if endpoint.isInUse { Text("In use") }
                } label: {
                    Text(endpoint.name).foregroundStyle(Theme.ink)
                    Text(endpoint.model.isEmpty ? endpoint.address : "\(endpoint.model) · \(endpoint.address)")
                        .foregroundStyle(Theme.secondaryInk)
                        .textSelection(.enabled)
                }
            }
        } header: {
            Text("Your Servers")
        } footer: {
            Text("Their models are in the list above. Add a server in Hermes.")
        }
    }
}
