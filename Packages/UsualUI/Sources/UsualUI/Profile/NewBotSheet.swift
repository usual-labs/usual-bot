import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// Makes a Bot: what Grok's Create New Bot asks for, a name and a look, and what it's for if you
/// like, or a quick start that fills them in (`BotStarter`). Its model, skills and tools start from
/// Hermes's defaults and are changed in the Hermes app.
struct NewBotSheet: View {
    let editing: BotEditing
    /// Told the new Bot's contact ID, to open it.
    let created: (Contact.ID) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var about = ""
    /// The picture as picked, and as it will look: the middle square.
    @State private var picture: (file: Data, square: Data)?
    @State private var choosingPicture = false
    @State private var isDropTarget = false
    @State private var isCreating = false
    @State private var problem: String?
    /// Made, with something to say before it opens.
    @State private var made: (bot: NewBot, note: String)?
    /// The quick start picked last, while what it filled in stays as it was.
    @State private var started: (starter: BotStarter, name: String, picture: Data?)?

    /// A backup picked to restore, which shows Restore in place of New Bot.
    @State private var backup: PickedBackup?
    @State private var choosingBackup = false

    private static let previewID = "new-bot-preview"
    /// The most `/api/files/upload-stream` takes (`_MANAGED_FILE_MAX_BYTES`).
    private static let largestBackup = 100 * 1024 * 1024

    var body: some View {
        Group {
            if let backup {
                RestoreBotForm(editing: editing, backup: backup, back: { self.backup = nil }, created: created)
            } else {
                SheetForm(
                    title: Text("New Bot"), cancel: made == nil ? { dismiss() } : nil,
                    action: made != nil
                        ? SheetAction(title: "Open Chat", perform: finish)
                        : SheetAction(title: "Create", isEnabled: canCreate, perform: submit),
                    busy: isCreating ? "Creating…" : nil
                ) {
                    form
                }
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 420, height: 620)
        #endif
        .task { await editing.checkBackups() }
    }

    private var form: some View {
        Form {
            Section("Quick start") {
                StarterChips(selected: starter, pick: start)
                    .padding(.vertical, 4)
            }
            Section {
                VStack(spacing: 10) {
                    preview
                    HStack(spacing: 8) {
                        Button(picture == nil ? "Choose Picture…" : "Change Picture…") { choosingPicture = true }
                        if picture != nil {
                            Button("Remove", role: .destructive) { picture = nil }
                        }
                    }
                    .buttonStyle(.clickable(.bordered))
                }
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
            } footer: {
                Text("Without a picture it gets one of the app's faces.")
                    .frame(maxWidth: .infinity)
                    .multilineTextAlignment(.center)
            }
            Section {
                TextField("Name", text: $name, prompt: Text("Bot name"))
                    .textInputTint()
                    .onSubmit(submit)
                TextField("What it's for", text: $about, prompt: Text("What it's for (optional)"), axis: .vertical)
                    .textInputTint()
                    .lineLimit(1...4)
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    // Not once Create is pressed: the Bot being made is listed then, so its own
                    // name reads as taken.
                    if !isCreating, made == nil, let nameProblem, !name.isEmpty {
                        Text(nameProblem).foregroundStyle(Theme.danger)
                    }
                    Text("It starts with Hermes's own model, skills and tools. Change them in the Hermes app.")
                }
            }
            if editing.backups.canRestore, made == nil {
                Section {
                    Button("Restore from a Backup…") { choosingBackup = true }
                        .buttonStyle(.clickable(.borderless))
                } footer: {
                    Text("Makes a new Bot from a file saved with Back Up.")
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
        .disabled(isCreating || made != nil)
        .botPicturePicker(isPresented: $choosingPicture, picked: use)
        .fileImporter(isPresented: $choosingBackup, allowedContentTypes: UTType.botBackups) { result in
            guard case .success(let url) = result else { return }
            Task { await pick(url) }
        }
    }

    private func pick(_ url: URL) async {
        problem = nil
        guard let picked = await PickedBackup.load(url) else {
            problem = String(localized: "That file couldn't be read. Choose it again.")
            return
        }
        guard picked.data.count <= Self.largestBackup else {
            problem = String(localized: "That backup is over 100 MB, more than Hermes takes at once.")
            return
        }
        backup = picked
    }

    /// The face it would get, or the picture you chose, cropped as it will be.
    private var preview: some View {
        let botName = BotName(name)
        let seed = botName.profile.isEmpty ? "new" : botName.profile
        return ZStack {
            if let square = picture?.square, let image = AvatarArt.picture(square, for: Self.previewID) {
                image.resizable().interpolation(.high).scaledToFill()
                    .zoomedFrame(width: 88, height: 88)
                    .clipShape(Circle())
            } else {
                AgentAvatar(contact: Contact(id: seed, name: botName.title), size: 88)
            }
        }
        .overlay {
            if isDropTarget {
                Circle().strokeBorder(Theme.ink.opacity(0.4), style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
            }
        }
        .botPictureDrop(isTargeted: $isDropTarget, picked: use)
        .accessibilityElement()
        .accessibilityLabel(picture == nil ? Text("Bot face") : Text("Chosen picture"))
        .accessibilityAddTraits(.isImage)
    }

    private var starter: BotStarter? {
        guard let started, started.name == name, about == started.starter.role else { return nil }
        return started.starter
    }

    /// Fills in what a quick start gives, leaving alone what you typed or chose yourself.
    private func start(_ starter: BotStarter) {
        let filled = starter.pick(avoiding: editing.namesInUse)
        let square = BotStarter.picture(of: filled.character)
        if name.isEmpty || name == started?.name { name = filled.name }
        if about.isEmpty || about == started?.starter.role { about = starter.role }
        if picture == nil || picture?.square == started?.picture { picture = square.map { (file: $0, square: $0) } }
        started = (starter, filled.name, square)
        problem = nil
    }

    private func use(_ data: Data) {
        guard let square = BotPictureFile.prepare(data) else {
            problem = String(localized: "That file isn't a picture Usual Bot can read.")
            return
        }
        problem = nil
        picture = (data, square)
    }

    private var nameProblem: String? {
        BotName(name).problem(taken: editing.takenNames)
    }

    private var canCreate: Bool {
        !isCreating && made == nil && nameProblem == nil && editing.unavailable == nil
            && name.trimmingCharacters(in: .whitespacesAndNewlines).count <= AppModel.longestBotName
    }

    private func submit() {
        guard canCreate else { return }
        isCreating = true
        problem = nil
        let description = about.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                let bot = try await editing.create(
                    BotName(name), description.isEmpty ? nil : description, picture?.square)
                isCreating = false
                if let note = Self.note(for: bot, named: BotName(name).title) {
                    made = (bot, note)
                } else {
                    created(bot.id)
                    dismiss()
                }
            } catch {
                problem = String(localized: "The Bot wasn't made. \(AppModel.describe(error))")
                isCreating = false
            }
        }
    }

    private func finish() {
        if let made { created(made.bot.id) }
        dismiss()
    }

    /// What to say before the new Bot's chat opens, if anything.
    static func note(for bot: NewBot, named name: String) -> String? {
        var notes: [String] = []
        if !bot.canReply {
            notes.append(
                String(
                    localized:
                        "\(name) is ready, but it can't reply yet: Hermes found no model it can use. Choose one for it in the Hermes app."
                ))
        }
        if bot.pictureFailed {
            notes.append(
                String(localized: "\(name) is ready, but its picture didn't save. Try again from its profile."))
        }
        return notes.isEmpty ? nil : notes.joined(separator: "\n\n")
    }
}

#Preview("New Bot") {
    NewBotSheet(
        editing: BotEditing(
            unavailable: nil, takenNames: ["scout"], create: { name, _, _ in NewBot(id: name.profile) },
            rename: { _, _ in }, setPicture: { _, _ in }, removePicture: { _ in }, hide: { _ in },
            delete: { _ in },
            canDelete: { _ in true }, rooms: { _ in [] }),
        created: { _ in })
}
