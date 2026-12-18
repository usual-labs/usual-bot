import HermesKit
import SwiftUI

/// "What should it help with?": a new user's first Bot in one tap. Picking what it's for fills in a
/// name, a drawn picture and a role (`BotStarter`); Edit changes any of them, and Create makes the
/// Bot as New Bot does, then opens its chat. The way in for "I'm new"; the host gives it its window
/// or screen and decides where Back goes.
public struct FirstBotView: View {
    let editing: BotEditing
    /// Told the new Bot's contact ID, to open its chat.
    let created: (Contact.ID) -> Void

    @State private var starter: BotStarter?
    @State private var name = ""
    @State private var role = ""
    /// The picture as it will be sent: the starter's drawn face, or one you chose.
    @State private var picture: Data?
    @State private var isEditing = false
    @State private var choosingPicture = false
    @State private var isCreating = false
    @State private var problem: String?
    /// Made, with something to say before its chat opens.
    @State private var made: (bot: NewBot, note: String)?
    @FocusState private var nameFocused: Bool

    private static let previewID = "first-bot-preview"

    @MainActor public init(model: AppModel, created: @escaping (Contact.ID) -> Void) {
        self.init(editing: BotEditing(model), created: created)
    }

    init(editing: BotEditing, created: @escaping (Contact.ID) -> Void) {
        self.editing = editing
        self.created = created
    }

    public var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 0) {
                    Text("What should it help with?")
                        .scaledFont(size: 25, weight: .bold)
                        .multilineTextAlignment(.center)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, 24)
                    Text("You can make more Bots later.")
                        .scaledFont(size: 15)
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.center)
                        .padding(.top, 4)
                        .padding(.bottom, 18)
                    StarterChips(selected: starter, pick: pick, centered: true)
                    if starter != nil {
                        card.padding(.top, 22)
                    }
                    notes.padding(.top, 14)
                }
                .padding(.horizontal, 18)
                .disabled(isCreating || made != nil)
            }
            .scrollBounceBehavior(.basedOnSize)
            createButton
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
        }
        .frame(maxWidth: 460)
        .frame(maxWidth: .infinity)
        .background(Theme.window)
        .botPicturePicker(isPresented: $choosingPicture, picked: use)
    }

    /// The Bot it will make: its picture, name and role, or fields for them after Edit.
    private var card: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                avatar
                if isEditing {
                    VStack(alignment: .leading, spacing: 6) {
                        TextField("Name", text: $name, prompt: Text("Bot name"))
                            .textInputTint()
                            .focused($nameFocused)
                            .onSubmit(submit)
                        TextField("Role", text: $role, prompt: Text("What it's for"), axis: .vertical)
                            .textInputTint()
                            .lineLimit(1...3)
                    }
                    .textFieldStyle(.roundedBorder)
                } else {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name).scaledFont(size: 19, weight: .semibold)
                        if !role.isEmpty {
                            Text(role)
                                .scaledFont(size: 14)
                                .foregroundStyle(Theme.secondaryInk)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                if !isEditing {
                    Button("Edit") {
                        isEditing = true
                        nameFocused = true
                    }
                    .buttonStyle(.clickable)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityLabel(Text("Edit \(name)"))
                }
            }
            if isEditing {
                HStack(spacing: 8) {
                    Button("Choose Picture…") { choosingPicture = true }
                    Spacer(minLength: 0)
                    Button("Done") { isEditing = false }
                        .disabled(nameProblem != nil)
                }
                .buttonStyle(.clickable(.bordered))
                // Not once Create is pressed: the Bot being made is listed then, so its own name
                // reads as taken.
                if !isCreating, made == nil, let nameProblem, !name.isEmpty {
                    Text(nameProblem).scaledFont(size: 13).foregroundStyle(Theme.danger)
                }
            }
        }
        .padding(16)
        .background(Theme.pane, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    @ViewBuilder private var avatar: some View {
        Group {
            if let picture, let image = AvatarArt.picture(picture, for: Self.previewID) {
                image.resizable().interpolation(.high).scaledToFill()
            } else {
                AgentAvatar(contact: Contact(id: BotName(name).profile, name: name), size: 58, showsStatus: false)
            }
        }
        .zoomedFrame(width: 58, height: 58)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    @ViewBuilder private var notes: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let note = made?.note {
                Text(note).foregroundStyle(Theme.ink)
            }
            if let problem {
                Text(problem).foregroundStyle(Theme.danger)
            }
            if let reason = editing.unavailable, made == nil {
                Text(reason).foregroundStyle(Theme.secondaryInk)
            }
        }
        .scaledFont(size: 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The full-width button under it all: Create, then Open Chat if there's a note to read first.
    private var createButton: some View {
        Group {
            if made != nil {
                Button(action: finish) { wide(Text("Open Chat")) }
            } else if isCreating {
                Button {
                } label: {
                    wide(
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small)
                            Text("Creating…")
                        })
                }
                .disabled(true)
            } else {
                Button(action: submit) { wide(Text(createTitle)) }
                    .keyboardShortcut(.defaultAction)
                    .disabled(!canCreate)
            }
        }
        .buttonStyle(.inkProminent)
        .controlSize(.extraLarge)
    }

    private func wide(_ label: some View) -> some View {
        label.frame(maxWidth: .infinity)
    }

    /// "Create Pip", once there's a name to say.
    private var createTitle: String {
        let title = BotName(name).title
        return title.isEmpty ? String(localized: "Create") : String(localized: "Create \(title)")
    }

    private func pick(_ picked: BotStarter) {
        let filled = picked.pick(avoiding: editing.namesInUse)
        starter = picked
        name = filled.name
        role = picked.role
        picture = BotStarter.picture(of: filled.character)
        problem = nil
    }

    private func use(_ data: Data) {
        guard let square = BotPictureFile.prepare(data) else {
            problem = String(localized: "That file isn't a picture Usual Bot can read.")
            return
        }
        problem = nil
        picture = square
    }

    private var nameProblem: String? { BotName(name).problem(taken: editing.takenNames) }

    private var canCreate: Bool {
        starter != nil && !isCreating && made == nil && nameProblem == nil && editing.unavailable == nil
            && name.trimmingCharacters(in: .whitespacesAndNewlines).count <= AppModel.longestBotName
    }

    private func submit() {
        guard canCreate else { return }
        isCreating = true
        isEditing = false
        problem = nil
        let botName = BotName(name)
        let description = role.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                let bot = try await editing.create(botName, description.isEmpty ? nil : description, picture)
                isCreating = false
                if let note = NewBotSheet.note(for: bot, named: botName.title) {
                    made = (bot, note)
                } else {
                    created(bot.id)
                }
            } catch {
                problem = String(localized: "\(botName.title) wasn't made. \(AppModel.describe(error))")
                isCreating = false
            }
        }
    }

    private func finish() {
        if let made { created(made.bot.id) }
    }
}

#Preview("First Bot") {
    FirstBotView(
        editing: BotEditing(
            unavailable: nil, takenNames: ["pip"], create: { name, _, _ in NewBot(id: name.profile) },
            rename: { _, _ in }, setPicture: { _, _ in }, removePicture: { _ in }, hide: { _ in },
            delete: { _ in },
            canDelete: { _ in true }, rooms: { _ in [] }),
        created: { _ in })
}
