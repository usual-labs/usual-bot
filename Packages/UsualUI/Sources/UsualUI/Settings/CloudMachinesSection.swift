import HermesKit
import SwiftUI

/// Hermes Cloud: the machines the Hermes you're connected to lists from Nous, each with its state
/// and Add. Settings › Gateway shows it for the gateway in use, Add Gateway for the one it left.
/// Hidden on a Hermes without the Cloud routes. Reading the list never wakes a machine; Add on one
/// that's asleep asks first, because starting it runs on the Hermes Cloud plan.
struct CloudMachinesSection: View {
    let model: AppModel
    /// Settings, where Ask Hermes can reach the main Bot to sign in to Nous. Add Gateway isn't
    /// connected to it, so there the section just stays hidden.
    var offersSignIn = true
    /// Whether it lists the machines when it appears. Add Gateway loads them once for the screen
    /// instead (`CloudMachines.load`): the section steps out while you type, and coming back
    /// mustn't ask the network again.
    var loads = true

    @State private var confirming: CloudMachine?

    private var cloud: CloudMachines { model.cloudMachines }

    var body: some View {
        content
            .task(id: "\(model.cloudHomeGateway?.id ?? "")-\(isOnline)") {
                if loads, isOnline { await cloud.load() }
            }
    }

    @ViewBuilder private var content: some View {
        switch cloud.phase {
        case .hidden:
            EmptyView()
        case .needsSignIn:
            if offersSignIn {
                Section {
                    LabeledContent {
                        Button("Ask Hermes…") {
                            model.askHermes(
                                String(localized: "Sign in to Nous Portal so you can list my Hermes Cloud machines."))
                        }
                        .disabled(!isOnline)
                    } label: {
                        Text("Sign in to Nous to see your Cloud machines.")
                    }
                } header: {
                    Text("Hermes Cloud")
                }
            }
        case .failed(let problem):
            Section {
                LabeledContent {
                    Button("Try Again") { Task { await cloud.refresh() } }
                        .disabled(cloud.isLoading || !isOnline)
                } label: {
                    Text(problem).foregroundStyle(Theme.secondaryInk)
                }
            } header: {
                Text("Hermes Cloud")
            }
        case .ready:
            if !cloud.machines.isEmpty { machines }
        }
    }

    private var machines: some View {
        Section {
            ForEach(cloud.machines) { machine in
                LabeledContent {
                    action(for: machine)
                } label: {
                    Text(machine.name)
                    Text(stateLine(of: machine))
                }
                // On the machine's own row: a form gives a section's modifiers to each of its rows,
                // which would ask once per machine.
                .confirmationDialog(
                    Text("Start \(machine.name)?"),
                    isPresented: Binding(
                        get: { confirming?.id == machine.id }, set: { if !$0 { confirming = nil } }),
                    titleVisibility: .visible
                ) {
                    Button("Start") { add(machine) }
                } message: {
                    Text("It runs on your Hermes Cloud plan.")
                }
            }
        } header: {
            Text("Hermes Cloud")
        } footer: {
            if let problem = cloud.problem {
                Text(problem).foregroundStyle(Theme.danger)
            } else if atLimit {
                Text("Usual Bot connects to two gateways at most. Sign out of one to add a machine.")
            }
        }
    }

    @ViewBuilder private func action(for machine: CloudMachine) -> some View {
        if let saved = model.savedGateway(for: machine) {
            if saved.id == model.activeGateway?.id, model.returnGatewayID == nil {
                Text("In use").foregroundStyle(Theme.secondaryInk)
            } else {
                Button("Switch") { model.switchTo(saved.id) }
            }
        } else if cloud.adding?.id == machine.id {
            ProgressView().controlSize(.small)
        } else {
            Button(machine.state == .asleep ? "Add…" : "Add") {
                if machine.state == .asleep { confirming = machine } else { add(machine) }
            }
            .disabled(cloud.adding != nil || !model.canAddCloudMachine || !isOnline)
        }
    }

    private func stateLine(of machine: CloudMachine) -> String {
        if let adding = cloud.adding, adding.id == machine.id {
            return adding.step == .starting ? String(localized: "Starting…") : String(localized: "Connecting…")
        }
        switch machine.state {
        case .running:
            return machine.address == nil ? String(localized: "Setting up") : String(localized: "Running")
        case .asleep: return String(localized: "Asleep")
        case .starting: return String(localized: "Starting…")
        }
    }

    /// At the limit, with a machine left that isn't one of this device's gateways.
    private var atLimit: Bool {
        !model.canAddCloudMachine && cloud.machines.contains { model.savedGateway(for: $0) == nil }
    }

    /// Settings needs the gateway in use online; Add Gateway asks the one it left directly.
    private var isOnline: Bool { model.returnGatewayID != nil || model.link.isOnline }

    private func add(_ machine: CloudMachine) {
        confirming = nil
        Task { await model.addCloudMachine(machine) }
    }
}
