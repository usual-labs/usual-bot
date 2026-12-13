import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// A backup picked in New Bot, before it's restored.
struct PickedBackup: Equatable {
    let filename: String
    let data: Data

    /// Reads a file picked in New Bot. Off the main thread: a backup can be large.
    static func load(_ url: URL) async -> PickedBackup? {
        await Task.detached(priority: .userInitiated) {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else { return nil }
            return PickedBackup(filename: url.lastPathComponent, data: data)
        }.value
    }
}

/// New Bot's Restore page: a backup becomes a new Bot, under a name no Bot has. Nothing that's there
/// changes, so one sentence says so in place of a separate confirmation.
struct RestoreBotForm: View {
    let editing: BotEditing
    let backup: PickedBackup
    /// Back to New Bot.
    let back: () -> Void
    /// Told the new Bot's contact ID, to open it.
    let created: (Contact.ID) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var isRestoring = false
    @State private var problem: String?
    @State private var made: (bot: NewBot, note: String)?

    init(
        editing: BotEditing, backup: PickedBackup, back: @escaping () -> Void,
        created: @escaping (Contact.ID) -> Void
    ) {
        self.editing = editing
        self.backup = backup
        self.back = back
        self.created = created
        _name = State(initialValue: BotBackupName.suggested(fromFile: backup.filename, taken: editing.takenNames))
    }

    var body: some View {
        SheetForm(
            title: Text("Restore Bot"), cancel: made == nil && !isRestoring ? back : nil,
            action: made != nil
                ? SheetAction(title: "Open Chat", perform: finish)
                : SheetAction(title: "Restore", isEnabled: canRestore, perform: restore),
            busy: isRestoring ? "Restoring…" : nil
        ) {
            Form {
                Section {
                    TextField("Name", text: $name, prompt: Text("Bot name"))
                        .textInputTint()
                        .onSubmit(restore)
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        // Not once Restore is pressed: the Bot being made is listed then, so its
                        // own name reads as taken.
                        if !isRestoring, made == nil, let nameProblem, !name.isEmpty {
                            Text(nameProblem).foregroundStyle(Theme.danger)
                        }
                        Text("“\(backup.filename)” becomes a new Bot. No Bot that's here changes.")
                    }
                }
                if let note = made?.note {
                    Section {
                        Text(note).foregroundStyle(Theme.ink)
                    }
                }
                if let problem {
                    Section {
                        Text(problem).foregroundStyle(Theme.danger)
                    }
                }
                if let reason = editing.unavailable, made == nil {
                    Section {
                        Text(reason).foregroundStyle(Theme.secondaryInk)
                    }
                }
            }
            .disabled(isRestoring || made != nil)
        }
    }

    private var nameProblem: String? {
        BotName(name).problem(taken: editing.takenNames)
    }

    private var canRestore: Bool {
        !isRestoring && made == nil && nameProblem == nil && editing.unavailable == nil
            && name.trimmingCharacters(in: .whitespacesAndNewlines).count <= AppModel.longestBotName
    }

    private func restore() {
        guard canRestore else { return }
        isRestoring = true
        problem = nil
        let botName = BotName(name)
        Task {
            do {
                let bot = try await editing.restore(backup.data, botName)
                isRestoring = false
                AccessibilityNotification.Announcement(String(localized: "\(botName.title) is restored.")).post()
                // Always a word before its chat opens: a backup holds no keys.
                made = (bot, NewBotSheet.note(for: bot, named: botName.title) ?? Self.done(botName.title))
            } catch {
                problem = String(localized: "The Bot wasn't restored. \(AppModel.describe(error))")
                isRestoring = false
            }
        }
    }

    static func done(_ name: String) -> String {
        String(localized: "\(name) is restored. Backups leave out keys, so add any it needs in Hermes.")
    }

    private func finish() {
        if let made { created(made.bot.id) }
        dismiss()
    }
}

extension UTType {
    /// What Restore offers to open: Hermes's backups, `.tar.gz` and `.tgz`.
    static let botBackups: [UTType] = [.gzip, UTType(filenameExtension: "tgz") ?? .gzip]
}
