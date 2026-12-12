import HermesKit
import SwiftUI

/// The words for the free model's limits, as Desktop says them, with no number Hermes doesn't give.
enum FreeModelWords {
    static var limits: Text { Text("Free, with limits. Sign in to Nous for a bigger allowance.") }
}

/// Models and keys' "Free Model": Nous's free model when Hermes offers it, whether it's in use, and
/// Use Free Model, which asks first. Hidden when Hermes doesn't offer it.
struct FreeModelSection: View {
    let setup: ModelSetup
    let isOnline: Bool

    var body: some View {
        if let free = setup.freeModel {
            Section {
                FreeModelRow(setup: setup, free: free, isOnline: isOnline)
            } header: {
                Text("Free Model")
            } footer: {
                FreeModelWords.limits
            }
        }
    }
}

/// The free model, in use or with Use Free Model, and a browser check when Nous wants one.
struct FreeModelRow: View {
    let setup: ModelSetup
    let free: FreeModel
    let isOnline: Bool
    @State private var confirming = false
    @State private var isSaving = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        LabeledContent {
            if setup.usesFreeModel {
                Text("In use")
            } else {
                HStack(spacing: 6) {
                    if isSaving { ProgressView().controlSize(.small) }
                    Button("Use Free Model…") { confirming = true }
                        .disabled(!isOnline || isSaving)
                }
            }
        } label: {
            Text(free.label).foregroundStyle(Theme.ink)
            Text(free.model).foregroundStyle(Theme.secondaryInk).textSelection(.enabled)
        }
        .confirmationDialog(
            Text("Use the free model for your main Bot and new Bots?"), isPresented: $confirming,
            titleVisibility: .visible
        ) {
            Button("Use Free Model") { use() }
        } message: {
            Text("Bots with a model of their own keep it.")
        }
        if let check = free.check, !setup.isSample {
            HStack {
                Text("Nous wants a quick check in your browser.").foregroundStyle(Theme.ink)
                Spacer(minLength: 8)
                Button("Open Check") { openURL(check) }.disabled(!isOnline)
            }
        }
    }

    private func use() {
        isSaving = true
        Task {
            if case .failed(let reason) = await setup.useFreeModel() {
                setup.problem = String(localized: "Couldn't switch to the free model: \(reason)")
            }
            isSaving = false
        }
    }
}
