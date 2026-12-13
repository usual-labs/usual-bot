import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// Back Up… in a Bot's profile: Hermes packs the Bot into one file, then you choose where it goes,
/// a save panel on the Mac and Files on iPhone. Shown only where the gateway can (Hermes 1.0).
struct BackUpSection: View {
    let contact: Contact
    @Environment(\.botEditing) private var editing
    @State private var packing: Task<Void, Never>?
    @State private var file: BotBackupFile?
    @State private var isSaving = false
    @State private var outcome: Outcome?

    private enum Outcome: Equatable {
        case saved(String)
        case failed(String)
    }

    /// Asks whether the gateway can back up from the profile's own load (`ProfilePanel.loadCounts`),
    /// since this shows nothing until it can.
    var body: some View {
        if let editing, editing.backups.canBackUp {
            Section {
                if packing != nil {
                    HStack(spacing: 10) {
                        ProgressView().controlSize(.small)
                        Text("Making a backup…").foregroundStyle(Theme.secondaryInk)
                        Spacer(minLength: 8)
                        Button("Cancel") { packing?.cancel() }
                            .buttonStyle(.clickable(.borderless))
                    }
                    .accessibilityElement(children: .combine)
                } else {
                    Button("Back Up…") { start(editing) }
                        .buttonStyle(.clickable(.borderless))
                        .disabled(editing.unavailable != nil)
                        .accessibilityHint(Text("Saves \(contact.name) to one file"))
                }
            } footer: {
                footer(editing)
            }
            .fileExporter(
                isPresented: $isSaving, item: file.map(BackupItem.init), contentTypes: [.gzip],
                defaultFilename: file?.filename
            ) { result in
                guard case .success(let url) = result else { return }
                show(.saved(url.lastPathComponent))
            }
            .onChange(of: contact.id) {
                packing?.cancel()
                file = nil
                outcome = nil
            }
        }
    }

    @ViewBuilder private func footer(_ editing: BotEditing) -> some View {
        switch outcome {
        case .saved(let name): Text("Saved “\(name)”.")
        case .failed(let problem): Text(problem).foregroundStyle(Theme.danger)
        case nil:
            if let reason = editing.unavailable {
                Text(reason)
            } else if contact.isMainBot {
                Text("Its settings, memory, skills and routines. Hermes leaves out keys and chats.")
            } else {
                Text("Its settings, memory, skills, routines and chats. Hermes leaves out keys.")
            }
        }
    }

    private func start(_ editing: BotEditing) {
        outcome = nil
        file = nil
        packing = Task {
            defer { packing = nil }
            do {
                let made = try await editing.backUp(contact)
                try Task.checkCancellation()
                file = made
                isSaving = true
            } catch {
                guard !(error is CancellationError), !Task.isCancelled else { return }
                show(.failed(String(localized: "The backup wasn't made. \(AppModel.describe(error))")))
            }
        }
    }

    private func show(_ outcome: Outcome) {
        self.outcome = outcome
        switch outcome {
        case .saved(let name): AccessibilityNotification.Announcement(String(localized: "Saved “\(name)”.")).post()
        case .failed(let problem): AccessibilityNotification.Announcement(problem).post()
        }
    }
}

/// A backup as the save panel and Files take it.
private struct BackupItem: Transferable {
    let file: BotBackupFile

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .gzip) { $0.file.data }
            .suggestedFileName { $0.file.filename }
    }
}
