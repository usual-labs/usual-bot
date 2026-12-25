import HermesKit
import SwiftUI

/// Deleting a Bot loses its whole Hermes profile, so it asks you to type the Bot's name first, as
/// `hermes profile delete` does. Nothing is the default button, so Return can't delete.
struct DeleteBotSheet: View {
    let contact: Contact
    /// The rooms the Bot is in.
    let rooms: [Contact]
    let delete: () async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var isDeleting = false
    @State private var problem: String?

    var body: some View {
        SheetForm(
            title: Text("Delete “\(contact.name)”?"), cancel: { dismiss() },
            action: SheetAction(
                title: "Delete Bot", role: .destructive, isEnabled: canDelete, isDefault: false, perform: submit),
            busy: isDeleting ? "Deleting…" : nil
        ) {
            form
        }
        #if os(macOS)
            .zoomedFrame(width: 440, height: 340)
        #else
            // Tall enough for the name field with the keyboard up; medium cut it off.
            .presentationDetents([.large])
        #endif
    }

    private var form: some View {
        Form {
            Section {
                Text(
                    "Deletes \(contact.name) everywhere, with its chats, routines, skills, memory, vault, keys and apps. This can't be undone."
                )
                if let note = Self.activityNote(for: contact) {
                    Text(note)
                }
                if !rooms.isEmpty {
                    Text(
                        "It stays listed in \(rooms.map(\.name).formatted(.list(type: .and))) but can't answer there."
                    )
                }
            }
            .foregroundStyle(.secondary)
            Section {
                // Not the name itself as the prompt: the empty field read as filled in.
                TextField("Name", text: $typed, prompt: Text("Bot's name"))
                    .textInputTint()
                    .labelsHidden()
                    .autocorrectionDisabled()
                    #if os(iOS)
                        .textInputAutocapitalization(.never)
                    #endif
                    .disabled(isDeleting)
                    .accessibilityLabel(Text("Type the Bot's name, \(contact.name), to confirm"))
            } header: {
                Text("Type \(contact.name) to confirm")
            } footer: {
                if let problem {
                    Text(problem).foregroundStyle(Theme.danger)
                }
            }
        }
        #if os(iOS)
            // A sheet's form leaves a header's worth of space above a first section with none.
            .contentMargins(.top, 8, for: .scrollContent)
        #endif
    }

    /// What deleting it now would cut short, if anything. A paused Bot is not working: the chat
    /// list uses `pausedSince` for that, even when a leftover activity still says working.
    static func activityNote(for contact: Contact) -> String? {
        if contact.pausedSince != nil, contact.activity == .working { return nil }
        switch contact.activity {
        case .idle: return nil
        case .working: return String(localized: "\(contact.name) is working on something. Deleting it stops that.")
        case .needsYou: return String(localized: "\(contact.name) is waiting on you. Deleting it drops that request.")
        }
    }

    private var canDelete: Bool {
        !isDeleting
            && typed.trimmingCharacters(in: .whitespacesAndNewlines)
                .compare(contact.name, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame
    }

    private func submit() {
        guard canDelete else { return }
        isDeleting = true
        problem = nil
        Task {
            do {
                try await delete()
                dismiss()
            } catch {
                problem = String(localized: "\(contact.name) wasn't deleted. \(AppModel.describe(error))")
                isDeleting = false
            }
        }
    }
}

#Preview("Delete a Bot") {
    let contacts = SampleData.contacts()
    DeleteBotSheet(contact: contacts[0], rooms: contacts.filter { $0.kind != .agent }, delete: {})
}
