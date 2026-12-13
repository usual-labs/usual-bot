import HermesKit
import SwiftUI

/// "I'm new", when Hermes has no model that works: the free model first, when Hermes offers it,
/// and Add a Key Instead, which opens Models and keys. Gone once Hermes can reply.
struct PowerHermesView: View {
    let setup: ModelSetup
    let isOnline: Bool
    @State private var addingKey = false
    @State private var confirming = false
    @State private var isSaving = false
    @State private var problem: String?

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 0) {
                    Text("How should Hermes reply?")
                        .scaledFont(size: 25, weight: .bold)
                        .multilineTextAlignment(.center)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, 24)
                    Text("Hermes needs a model before your Bot can answer.")
                        .scaledFont(size: 15)
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.center)
                        .padding(.top, 4)
                        .padding(.bottom, 18)
                    if let free = setup.freeModel { card(free) }
                    if let problem {
                        Text(problem)
                            .scaledFont(size: 14)
                            .foregroundStyle(Theme.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, 14)
                    }
                    if !isOnline {
                        Text("You're offline. You can do this when Hermes is back.")
                            .scaledFont(size: 14)
                            .foregroundStyle(Theme.secondaryInk)
                            .padding(.top, 14)
                    }
                }
                .padding(.horizontal, 18)
            }
            .scrollBounceBehavior(.basedOnSize)
            buttons
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
        }
        .frame(maxWidth: 460)
        .frame(maxWidth: .infinity)
        // A key or sign-in there may fix it: ask Hermes again, and this step goes once it can reply.
        .sheet(isPresented: $addingKey, onDismiss: { Task { await setup.refresh() } }) {
            ModelSetupSheet(setup: setup).environment(\.gatewayOnline, isOnline)
        }
        .confirmationDialog(
            Text("Use the free model for your main Bot and new Bots?"), isPresented: $confirming,
            titleVisibility: .visible
        ) {
            Button("Use Free Model", action: useFree)
        }
    }

    private func card(_ free: FreeModel) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Free Model").scaledFont(size: 17, weight: .semibold)
            Text("\(free.label) · \(free.model)")
                .scaledFont(size: 14)
                .foregroundStyle(Theme.secondaryInk)
            FreeModelWords.limits
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 4)
        }
        .accessibilityElement(children: .combine)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Theme.pane, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    @ViewBuilder private var buttons: some View {
        VStack(spacing: 10) {
            if setup.freeModel != nil {
                Button {
                    confirming = true
                } label: {
                    HStack(spacing: 8) {
                        if isSaving { ProgressView().controlSize(.small) }
                        isSaving ? Text("Switching…") : Text("Use Free Model")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.inkProminent)
                .controlSize(.extraLarge)
                .keyboardShortcut(.defaultAction)
                .disabled(!isOnline || isSaving)
                Button("Add a Key Instead") { addingKey = true }
                    .buttonStyle(.clickable)
                    .foregroundStyle(Theme.secondaryInk)
            } else {
                Button {
                    addingKey = true
                } label: {
                    Text("Add a Key").frame(maxWidth: .infinity)
                }
                .buttonStyle(.inkProminent)
                .controlSize(.extraLarge)
                .keyboardShortcut(.defaultAction)
            }
        }
    }

    private func useFree() {
        isSaving = true
        problem = nil
        Task {
            if case .failed(let reason) = await setup.useFreeModel() {
                problem = String(localized: "Couldn't switch to the free model: \(reason)")
            }
            isSaving = false
        }
    }
}
