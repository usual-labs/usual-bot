import HermesKit
import SwiftUI

/// The default model, with a provider and a model to choose instead. Changing it asks first: it's
/// the main Bot's model, and new Bots start with it.
struct DefaultModelSection: View {
    let setup: ModelSetup
    let isOnline: Bool
    @State private var provider = ""
    @State private var model = ""
    @State private var confirming: ModelSetup.Choice?
    /// A pricier model, and Hermes's words about it.
    @State private var pricier: (choice: ModelSetup.Choice, message: String)?
    @State private var isSaving = false

    var body: some View {
        Section {
            LabeledContent("In use") {
                Text(setup.summary ?? String(localized: "None")).textSelection(.enabled)
            }
            if setup.providers.isEmpty {
                Text("Sign in or add a key below, then choose a model here.")
                    .foregroundStyle(Theme.secondaryInk)
            } else {
                Picker("Provider", selection: $provider) {
                    ForEach(setup.providers) { Text($0.name).tag($0.slug) }
                }
                Picker("Model", selection: $model) {
                    ForEach(models, id: \.self) { Text($0).tag($0) }
                }
                if let choice, choice != setup.current {
                    HStack {
                        Button("Make Default") { confirming = choice }
                            .disabled(!isOnline || isSaving)
                        if isSaving { ProgressView().controlSize(.small) }
                    }
                }
            }
        } header: {
            Text("Default")
        } footer: {
            Text("Your main Bot and new Bots use it. For one chat, open its Bot's profile.")
        }
        .onAppear(perform: follow)
        .onChange(of: setup.current) { follow() }
        .onChange(of: setup.providers) { if !setup.providers.contains(where: { $0.slug == provider }) { follow() } }
        .onChange(of: provider) {
            if !models.contains(model) { model = models.first ?? "" }
        }
        .confirmationDialog(
            Text("Use \(confirming?.model ?? "") for your main Bot and new Bots?"),
            isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
            titleVisibility: .visible, presenting: confirming
        ) { choice in
            Button("Make Default") { save(choice, confirmed: false) }
        } message: { _ in
            Text("Bots with a model of their own keep it.")
        }
        .alert(
            Text("Use a pricier model?"),
            isPresented: Binding(get: { pricier != nil }, set: { if !$0 { pricier = nil } }),
            presenting: pricier
        ) { pricier in
            Button("Make Default") { save(pricier.choice, confirmed: true) }
            Button("Cancel", role: .cancel) {}
        } message: { pricier in
            Text(pricier.message)
        }
    }

    /// The chosen provider's models, with the one in use even when Hermes's shortlist leaves it out.
    private var models: [String] {
        var list = setup.providers.first { $0.slug == provider }?.models ?? []
        if let current = setup.current, current.provider == provider, !current.model.isEmpty,
            !list.contains(current.model)
        {
            list.insert(current.model, at: 0)
        }
        return list
    }

    private var choice: ModelSetup.Choice? {
        guard !provider.isEmpty, !model.isEmpty else { return nil }
        return ModelSetup.Choice(provider: provider, providerName: setup.name(of: provider), model: model)
    }

    /// Shows what's in use, or the first provider when that isn't one Hermes can use now.
    private func follow() {
        if let current = setup.current, setup.providers.contains(where: { $0.slug == current.provider }) {
            provider = current.provider
            model = current.model
        } else {
            provider = setup.providers.first?.slug ?? ""
            model = models.first ?? ""
        }
    }

    private func save(_ choice: ModelSetup.Choice, confirmed: Bool) {
        isSaving = true
        Task {
            switch await setup.setDefault(choice, confirmed: confirmed) {
            case .needsConfirmation(let message): pricier = (choice, message)
            case .failed(let reason):
                setup.problem = String(localized: "Couldn't change the default: \(reason)")
            case .switched, .next: break
            }
            isSaving = false
        }
    }
}

/// Providers Hermes signs in to with an account.
struct AccountsSection: View {
    let setup: ModelSetup
    let accounts: [ModelSetup.Account]
    let isOnline: Bool

    var body: some View {
        Section {
            ForEach(accounts) { AccountRow(setup: setup, account: $0, isOnline: isOnline) }
        } header: {
            Text("Accounts")
        } footer: {
            Text("You sign in in the browser. Hermes keeps the sign-in.")
        }
    }
}

private struct AccountRow: View {
    let setup: ModelSetup
    let account: ModelSetup.Account
    let isOnline: Bool
    @State private var confirmsSignOut = false
    @State private var pasted = ""
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LabeledContent {
                trailing
            } label: {
                Text(account.name).foregroundStyle(Theme.ink)
                if account.isSignedIn {
                    Text("Signed in").foregroundStyle(Theme.secondaryInk)
                } else if account.isFreeTrial {
                    Text("Free trial").foregroundStyle(Theme.secondaryInk)
                }
            }
            if let state = setup.signIns[account.id] { progress(state) }
        }
        .confirmationDialog(
            Text("Sign Hermes out of \(account.name)?"), isPresented: $confirmsSignOut, titleVisibility: .visible
        ) {
            Button("Sign Out", role: .destructive) { Task { _ = await setup.signOut(account) } }
        } message: {
            Text("Bots that use it stop replying until you sign in again.")
        }
    }

    @ViewBuilder private var trailing: some View {
        switch setup.signIns[account.id] {
        case .starting?, .code?, .browser?:
            Button("Cancel") { Task { await setup.cancelSignIn(account) } }
        case .failed?:
            signInButton(Text("Try Again"))
        case nil:
            if account.isSignedIn {
                if account.canSignOut {
                    Button("Sign Out…") { confirmsSignOut = true }.disabled(!isOnline)
                }
            } else if account.flow == .elsewhere {
                // Shown only when signed in, but say how in case Hermes changes its mind.
                if let command = account.command { Text(command).textSelection(.enabled) }
            } else {
                signInButton(Text("Sign In"))
            }
        }
    }

    private func signInButton(_ title: Text) -> some View {
        Button {
            Task { await setup.signIn(account) { openURL($0) } }
        } label: {
            title
        }
        .disabled(!isOnline)
        .accessibilityHint(Text("Opens \(account.name) in the browser"))
    }

    @ViewBuilder private func progress(_ state: ModelSetup.SignIn) -> some View {
        switch state {
        case .starting:
            waiting(Text("Starting…"))
        case .code(let code, let page):
            Text("Enter this code on the page that opened:").foregroundStyle(Theme.ink)
            HStack(spacing: 12) {
                Text(code)
                    .font(.title3.monospaced().weight(.semibold))
                    .textSelection(.enabled)
                    .accessibilityLabel(Text("Code \(code)"))
                Button("Copy") { Clipboard.copy(code) }
                if !setup.isSample { Button("Open Page") { openURL(page) } }
            }
            waiting(Text("Waiting for you to finish…"))
        case .browser(let page):
            Text("Finish on the page that opened. If it shows a code, paste it here.")
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                TextField("Code or page address", text: $pasted)
                    .textInputTint()
                    .autocorrectionDisabled()
                Button("Send") {
                    let code = pasted
                    pasted = ""
                    Task { await setup.finishSignIn(account, with: code) }
                }
                .disabled(pasted.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            if !setup.isSample { Button("Open Page") { openURL(page) } }
        case .failed(let reason):
            Text(reason).foregroundStyle(Theme.needsYouInk).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func waiting(_ text: Text) -> some View {
        HStack(spacing: 6) {
            ProgressView().controlSize(.small)
            text.foregroundStyle(Theme.secondaryInk)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Providers that take an API key: the ones saved, with Remove, and a masked field for another.
/// A key is checked with the provider before Hermes saves it, and never shown again.
struct KeysSection: View {
    let setup: ModelSetup
    let keys: [ModelSetup.Key]
    let isOnline: Bool
    @State private var adding: ModelSetup.Key.ID?
    @State private var value = ""
    @State private var removing: ModelSetup.Key?

    var body: some View {
        Section {
            ForEach(keys.filter(\.isSet)) { key in
                LabeledContent {
                    Button("Remove…", role: .destructive) { removing = key }.disabled(!isOnline)
                } label: {
                    Text(key.providerName).foregroundStyle(Theme.ink)
                    Text("Key saved").foregroundStyle(Theme.secondaryInk)
                }
            }
            if setup.checksKeys, !unset.isEmpty {
                Picker("Add a key for", selection: $adding) {
                    Text("Choose…").tag(ModelSetup.Key.ID?.none)
                    ForEach(unset) { Text($0.providerName).tag(Optional($0.id)) }
                }
                if let key = unset.first(where: { $0.id == adding }) { field(for: key) }
            }
        } header: {
            Text("API Keys")
        } footer: {
            Text("Hermes checks each key with the provider before saving it.")
        }
        .onChange(of: adding) { value = "" }
        // The key isn't kept once you leave.
        .onDisappear { value = "" }
        .confirmationDialog(
            Text("Remove the \(removing?.providerName ?? "") key from Hermes?"),
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            titleVisibility: .visible, presenting: removing
        ) { key in
            Button("Remove", role: .destructive) { Task { _ = await setup.remove(key) } }
        } message: { _ in
            Text("Bots that use it stop replying.")
        }
    }

    private var unset: [ModelSetup.Key] { keys.filter { !$0.isSet } }

    @ViewBuilder private func field(for key: ModelSetup.Key) -> some View {
        let checking = setup.checking.contains(key.id)
        SecureField(text: $value, prompt: Text("Paste the key")) {
            Text("\(key.providerName) API key")
        }
        .textContentType(.password)
        .autocorrectionDisabled()
        .textInputTint()
        .disabled(checking)
        HStack(spacing: 12) {
            Button {
                let entered = value
                Task {
                    if await setup.save(entered, for: key) {
                        value = ""
                        adding = nil
                    }
                }
            } label: {
                checking ? Text("Checking…") : Text("Check and Save")
            }
            .disabled(value.trimmingCharacters(in: .whitespaces).isEmpty || checking || !isOnline)
            if checking { ProgressView().controlSize(.small) }
            Spacer(minLength: 0)
            if let page = key.page, !setup.isSample {
                Link("Get a Key", destination: page)
            }
        }
    }
}
