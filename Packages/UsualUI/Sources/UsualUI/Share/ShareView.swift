import HermesKit
import SwiftUI

/// The share extension's whole screen. You pick a Bot or room from the list the app left
/// (`ShareTargets`, the ones you message most first), add a note if you like, and Send. On iPhone
/// it sends from here (`ShareSender`); when it can't, and always on the Mac, it leaves the item
/// for the app with the chat picked (`SharedItem.Target`), and on iPhone opens the app. Before the
/// app has left a list (signed out, or an older version), it saves the item and opens the app,
/// which asks which chat it goes to.
public struct ShareView: View {
    let providers: [NSItemProvider]
    let container: ShareContainer?
    /// The Bots' avatars the app leaves for the widgets, drawn as it draws them: the list shows a
    /// Bot's uploaded picture from there, which `ShareTargets` doesn't carry.
    let glance: GlanceStore?
    /// The conversation a suggestion in the share sheet's top row picked, if any.
    let suggested: String?
    let sender: ShareSender
    /// Leaves the item to the app: `true` opens it in front (iPhone), `false` has it send without
    /// coming forward (the Mac). Whether that worked.
    let handOff: (_ inFront: Bool) async -> Bool
    /// Closes the extension: sent, left for the app, or nothing to do.
    let done: () -> Void
    let cancel: () -> Void

    public init(
        providers: [NSItemProvider], container: ShareContainer?, glance: GlanceStore? = nil, suggested: String? = nil,
        sender: ShareSender = .live(), handOff: @escaping (_ inFront: Bool) async -> Bool,
        done: @escaping () -> Void, cancel: @escaping () -> Void
    ) {
        self.providers = providers
        self.container = container
        self.glance = glance
        self.suggested = suggested
        self.sender = sender
        self.handOff = handOff
        self.done = done
        self.cancel = cancel
    }

    private enum Phase: Equatable {
        case loading
        case picking
        case sending(String)
        case sent(String)
        /// The app sends it the next time it's open: the demo.
        case leftForApp(String)
        case nothing([String])
        case failed(String)
        /// Saved, but the app didn't open: why it's the app's to send, if there's more to say.
        case saved(String?)
        /// It may have reached the chat, so the app shows it rather than sending it.
        case unconfirmed(String)
    }

    @State private var phase = Phase.loading
    @State private var content = SharedContent()
    @State private var targets: ShareTargets?
    @State private var picked: Contact.ID?
    /// The Bots' avatars from `glance`, for light (`false`) and dark (`true`).
    @State private var pictures: [Bool: BotPictures] = [:]
    @Environment(\.colorScheme) private var colorScheme
    @State private var note = ""
    @State private var incoming = FileManager.default.temporaryDirectory.appending(
        path: "Shared-\(UUID().uuidString)", directoryHint: .isDirectory)

    public var body: some View {
        VStack(spacing: 0) {
            header
            Divider().overlay(Theme.border)
            switch phase {
            case .picking: picker.environment(\.botPictures, pictures[colorScheme == .dark])
            default: notice
            }
        }
        .background(Theme.window)
        .foregroundStyle(Theme.ink)
        .tint(Theme.ink)
        .task { await load() }
        .onDisappear { try? FileManager.default.removeItem(at: incoming) }
    }

    private var header: some View {
        HStack {
            switch phase {
            case .loading, .picking:
                Button("Cancel", action: cancel).keyboardShortcut(.cancelAction)
            case .sending:
                EmptyView()
            default:
                Spacer()
            }
            Spacer()
            switch phase {
            case .picking:
                Button("Send") { Task { await send() } }
                    .fontWeight(.semibold)
                    .keyboardShortcut(.defaultAction)
                    .disabled(pickedContact == nil)
            case .loading, .sending:
                EmptyView()
            default:
                Button("Done", action: done)
                    .fontWeight(.semibold)
                    .keyboardShortcut(.defaultAction)
            }
        }
        .buttonStyle(.clickable)
        .overlay { Text("Usual Bot").font(.headline).accessibilityAddTraits(.isHeader) }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
    }

    // MARK: - Picking

    private var pickedContact: Contact? {
        targets?.contacts.first { $0.id == picked }
    }

    private var picker: some View {
        Form {
            Section {
                Label(summary, systemImage: symbol)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(3)
                ForEach(content.problems, id: \.self) { problem in
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(Theme.needsYouInk)
                }
                TextField("Add a message", text: $note, axis: .vertical)
                    .textInputTint()
                    .lineLimit(1...5)
            }
            Section {
                ForEach(targets?.contacts ?? []) { contact in
                    ShareTargetRow(
                        contact: contact, members: members(of: contact), refusal: refusal(for: contact),
                        isPicked: contact.id == picked
                    ) { picked = contact.id }
                }
            } header: {
                Text("Send to")
            } footer: {
                if let contact = pickedContact { Text(footer(for: contact)) }
            }
        }
        .formStyle(.grouped)
    }

    private func footer(for contact: Contact) -> String {
        if let targets,
            let reason = ShareSender.handOffReason(to: contact, files: content.files.map(\.url), targets: targets),
            ShareSender.opensApp(for: reason, targets: targets)
        {
            return String(localized: "Usual Bot opens to send this.")
        }
        return String(localized: "It goes to \(contact.name) as a message.")
    }

    private var summary: String {
        if let first = content.files.first {
            return content.files.count == 1
                ? first.name : String(localized: "\(first.name) and \(content.files.count - 1) more")
        }
        let line = content.message.replacingOccurrences(of: "\n", with: " ")
        return line.count > 80 ? String(line.prefix(80)) + "…" : line
    }

    private var symbol: String {
        if !content.files.isEmpty { return content.files.count > 1 ? "doc.on.doc" : "doc" }
        return content.links.isEmpty ? "text.alignleft" : "link"
    }

    /// Rooms take text only, like the room's message box.
    private func refusal(for contact: Contact) -> String? {
        guard contact.kind != .agent, !content.files.isEmpty else { return nil }
        return String(localized: "Rooms take text and links only. Pick a Bot to send files.")
    }

    private func members(of contact: Contact) -> [Contact] {
        let byID = Dictionary(
            (targets?.contacts ?? []).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return ContactList.members(of: contact, in: byID)
    }

    // MARK: - What happened

    @ViewBuilder private var notice: some View {
        switch phase {
        case .picking:
            EmptyView()
        case .loading:
            progress(String(localized: "Reading what you shared…"))
        case .sending(let name):
            progress(String(localized: "Sending to \(name)…"))
        case .sent(let name):
            message(
                "checkmark.circle", String(localized: "Sent to \(name)"),
                String(localized: "The reply comes in Usual Bot."))
        case .leftForApp(let name):
            message(
                "tray.and.arrow.up", String(localized: "Usual Bot sends it to \(name)"),
                String(localized: "It goes the next time Usual Bot is open."))
        case .nothing(let problems):
            message(
                "square.and.arrow.up.trianglebadge.exclamationmark", String(localized: "Nothing to share"),
                problems.isEmpty
                    ? String(localized: "Usual Bot takes text, web links, images and files.")
                    : problems.joined(separator: " "))
        case .failed(let reason):
            message("exclamationmark.triangle", String(localized: "Couldn't share it"), reason)
        case .saved(let reason):
            message(
                "tray.and.arrow.down", String(localized: "Open Usual Bot to send it"),
                [reason, String(localized: "It's saved here and goes when you open Usual Bot.")]
                    .compactMap { $0 }.joined(separator: " "))
        case .unconfirmed(let name):
            message(
                "questionmark.circle", String(localized: "It may not have reached \(name)"),
                String(
                    localized:
                        "The gateway stopped answering. Check \(name)'s chat; Usual Bot keeps a copy."
                ))
        }
    }

    private func progress(_ title: String) -> some View {
        VStack(spacing: 14) {
            ProgressView()
            Text(title).font(.headline)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func message(_ symbol: String, _ title: String, _ detail: String) -> some View {
        VStack(spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 34))
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
            Text(title).font(.headline).multilineTextAlignment(.center)
            Text(detail)
                .font(.subheadline)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    // MARK: - Steps

    private func load() async {
        guard phase == .loading else { return }
        guard let container else {
            return show(
                .failed(String(localized: "This build of Usual Bot was made without the App Group that sharing needs."))
            )
        }
        content = await ShareLoader.load(providers, into: incoming)
        guard !content.isEmpty else { return show(.nothing(content.problems)) }
        guard let targets = container.targets(), !targets.contacts.isEmpty else {
            // No list yet: the app asks which chat it goes to.
            return await leave(nil, inFront: true, reason: nil)
        }
        self.targets = targets
        if let glance {
            let bots = targets.contacts.filter { $0.kind == .agent }.map(\.id)
            for dark in [false, true] {
                let drawn = bots.compactMap { id in glance.picture(for: id, dark: dark).map { (id, $0) } }
                pictures[dark] = BotPictures(pictures: Dictionary(drawn, uniquingKeysWith: { first, _ in first }))
            }
        }
        picked = targets.contact(forConversation: suggested).flatMap { refusal(for: $0) == nil ? $0.id : nil }
        show(.picking)
    }

    private func send() async {
        guard let targets, let contact = pickedContact else { return }
        let files = content.files.map { (name: $0.name, url: $0.url) }
        if let reason = ShareSender.handOffReason(to: contact, files: files.map(\.url), targets: targets) {
            return await leave(
                contact, inFront: ShareSender.opensApp(for: reason, targets: targets),
                reason: reason.isEmpty ? nil : reason)
        }
        show(.sending(contact.name))
        let id = UUID()
        switch await sender.send(
            SharedContent.message(note: note, content.message), files: files, to: contact, on: targets, id: id)
        {
        case .sent:
            show(.sent(contact.name))
            // sleep-ok: long enough to read, as Messages' share sheet does.
            try? await Task.sleep(for: .seconds(1))
            done()
        case .handOff(let reason):
            await leave(contact, inFront: true, reason: reason.isEmpty ? nil : reason)
        case .unconfirmed:
            // Saved without a chat, for Send to, saying why: sent again blindly, it could come twice.
            content.problems.append(
                String(
                    localized: "This may already be in \(contact.name)'s chat. Check before sending again."))
            _ = try? container?.add(content, note: note)
            show(.unconfirmed(contact.name))
        }
    }

    /// Saves the item for the app, for `contact` when one is picked, and hands it over.
    private func leave(_ contact: Contact?, inFront: Bool, reason: String?) async {
        guard let container else { return }
        let target = contact.flatMap { contact in
            targets.map {
                SharedItem.Target(contactID: contact.id, name: contact.name, gateway: $0.key, shows: inFront)
            }
        }
        do {
            try container.add(content, note: note, target: target)
        } catch {
            return show(.failed(String(localized: "Couldn't save it: \(error.localizedDescription)")))
        }
        let handed = await handOff(inFront)
        if !handed {
            show(.saved(reason))
        } else if !inFront, let contact, ShareSender.canSend {
            // The demo's iPhone app sends it when it's next in front.
            show(.leftForApp(contact.name))
        } else {
            done()
        }
    }

    private func show(_ phase: Phase) {
        self.phase = phase
        let words: String? =
            switch phase {
            case .loading, .picking: nil
            case .sending(let name): String(localized: "Sending to \(name)")
            case .sent(let name): String(localized: "Sent to \(name)")
            case .leftForApp(let name): String(localized: "Usual Bot sends it to \(name)")
            case .nothing: String(localized: "Nothing to share")
            case .failed: String(localized: "Couldn't share it")
            case .saved: String(localized: "Open Usual Bot to send it")
            case .unconfirmed(let name): String(localized: "It may not have reached \(name)")
            }
        if let words { AccessibilityNotification.Announcement(words).post() }
    }
}
