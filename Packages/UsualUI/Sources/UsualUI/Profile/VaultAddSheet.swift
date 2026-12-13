import HermesKit
import SwiftUI

/// Adds a login, card or address to the agent's vault, or changes a saved one. What's typed lives
/// only in this sheet, and goes when it's saved or closed. Editing starts from what the list shows,
/// never a stored secret: a secret field left empty keeps the saved value.
struct VaultAddSheet: View {
    /// Everything the form holds, cleared in one go.
    private struct Typed {
        var label = ""
        var origin = ""
        var identifierType = VaultDraft.IdentifierType.email
        var identifier = ""
        var password = ""
        var authenticatorKey = ""
        var cardNumber = ""
        var cardholder = ""
        var expMonth = ""
        var expYear = ""
        var cvc = ""
        var line1 = ""
        var line2 = ""
        var city = ""
        var state = ""
        var postalCode = ""
        var country = ""
    }

    let list: VaultList
    /// The saved item being changed, or nil for a new one.
    private let item: VaultItem?

    @Environment(\.dismiss) private var dismiss
    @State private var kind: VaultDraft.Kind
    @State private var form = Typed()
    @State private var allowsUnencrypted = false
    @State private var isSaving = false

    init(list: VaultList, kind: VaultDraft.Kind) {
        self.list = list
        item = nil
        _kind = State(initialValue: kind)
    }

    /// Edits `item`, which `VaultItem.isEditable` allows.
    init(list: VaultList, editing item: VaultItem) {
        self.list = list
        self.item = item
        _kind = State(initialValue: VaultDraft.Kind(rawValue: item.kind) ?? .login)
        var form = Typed()
        form.label = item.label
        form.origin = item.origin ?? ""
        form.identifierType = item.identifierType.flatMap(VaultDraft.IdentifierType.init(rawValue:)) ?? .email
        form.identifier = item.identifier ?? ""
        _form = State(initialValue: form)
    }

    var body: some View {
        SheetForm(
            title: item == nil ? Text("New Item") : Text("Edit Item"), cancel: cancel,
            action: SheetAction(title: item == nil ? "Add" : "Save", isEnabled: canSave, perform: save),
            busy: busy
        ) {
            Form {
                Section {
                    if item == nil {
                        Picker("Kind", selection: $kind) {
                            Text("Login").tag(VaultDraft.Kind.login)
                            Text("Card").tag(VaultDraft.Kind.payment)
                            Text("Address").tag(VaultDraft.Kind.address)
                        }
                        .clickable()
                        .pickerStyle(.segmented)
                        .labelsHidden()
                    }
                    VaultTextField(title: "Name", text: $form.label)
                }
                Section {
                    switch kind {
                    case .login: login
                    case .payment: card
                    case .address: address
                    }
                } footer: {
                    if item != nil && kind != .login {
                        Text("Leave a field empty to keep what's saved.")
                    }
                }
                if list.isUnencrypted && sendsSecret {
                    Section { UnencryptedConsent(isAllowed: $allowsUnencrypted) }
                }
                if let problem = list.problem {
                    Section {
                        Text(problem).foregroundStyle(Theme.danger)
                    }
                }
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 440, height: 500)
        #endif
    }

    private func cancel() {
        form = Typed()
        dismiss()
    }

    @ViewBuilder private var login: some View {
        VaultTextField(title: "Site, like https://example.com", text: $form.origin, isLiteral: true)
        Picker("Sign in with", selection: $form.identifierType) {
            Text("Email").tag(VaultDraft.IdentifierType.email)
            Text("Phone").tag(VaultDraft.IdentifierType.phone)
            Text("Username").tag(VaultDraft.IdentifierType.username)
        }
        .clickable()
        .pickerStyle(.segmented)
        .labelsHidden()
        VaultTextField(title: "Email, phone or username", text: $form.identifier, isLiteral: true)
        if item == nil {
            VaultSecureField(title: "Password", text: $form.password)
            VaultSecureField(title: "Authenticator key (optional)", text: $form.authenticatorKey)
        } else {
            VaultSecureField(title: "Password", text: $form.password, prompt: "Password (leave empty to keep it)")
            VaultSecureField(
                title: "Authenticator key", text: $form.authenticatorKey,
                prompt: keyPrompt)
        }
    }

    @ViewBuilder private var card: some View {
        VaultSecureField(title: "Card number", text: $form.cardNumber)
        VaultTextField(title: "Name on card (optional)", text: $form.cardholder)
        HStack(spacing: 8) {
            VaultTextField(title: "MM", text: $form.expMonth, isLiteral: true)
            VaultTextField(title: "YYYY", text: $form.expYear, isLiteral: true)
            VaultSecureField(title: "CVC", text: $form.cvc)
        }
        VaultTextField(title: "Billing postal code (optional)", text: $form.postalCode, isLiteral: true)
    }

    @ViewBuilder private var address: some View {
        VaultTextField(title: "Address", text: $form.line1)
        VaultTextField(title: "Address line 2 (optional)", text: $form.line2)
        VaultTextField(title: "City", text: $form.city)
        VaultTextField(title: "State or region (optional)", text: $form.state)
        VaultTextField(title: "Postal code", text: $form.postalCode, isLiteral: true)
        VaultTextField(title: "Country", text: $form.country)
    }

    private var draft: VaultDraft {
        switch kind {
        case .login:
            .login(
                label: form.label, origin: form.origin, identifierType: form.identifierType,
                identifier: form.identifier, password: form.password, authenticatorKey: form.authenticatorKey)
        case .payment:
            .payment(
                label: form.label, cardNumber: form.cardNumber, cardholder: form.cardholder, expMonth: form.expMonth,
                expYear: form.expYear, cvc: form.cvc, postalCode: form.postalCode)
        case .address:
            .address(
                label: form.label, line1: form.line1, line2: form.line2, city: form.city, state: form.state,
                postalCode: form.postalCode, country: form.country)
        }
    }

    private var busy: LocalizedStringKey? {
        guard isSaving else { return nil }
        return item == nil ? "Adding…" : "Saving…"
    }

    private var keyPrompt: LocalizedStringKey {
        item?.hasOtp == true ? "Authenticator key (leave empty to keep it)" : "Authenticator key (optional)"
    }

    /// What Save sends to `vault.update`: only what changed.
    private var edit: VaultEdit? {
        item.map { VaultEdit(item: $0, draft: draft) }
    }

    /// A new item always carries a secret; an edit only once one is typed.
    private var sendsSecret: Bool {
        edit?.carriesSecret ?? true
    }

    private var canSave: Bool {
        (edit?.isComplete ?? draft.isComplete) && !isSaving
            && (!list.isUnencrypted || !sendsSecret || allowsUnencrypted)
    }

    private func save() {
        guard canSave else { return }
        isSaving = true
        let edit = self.edit
        Task {
            // A failure keeps the form to fix and try again, unless you cancel.
            let saved =
                if let edit {
                    await list.update(edit, allowingUnencrypted: allowsUnencrypted)
                } else {
                    await list.add(draft, allowingUnencrypted: allowsUnencrypted)
                }
            if saved {
                form = Typed()
                dismiss()
            }
            isSaving = false
        }
    }
}
