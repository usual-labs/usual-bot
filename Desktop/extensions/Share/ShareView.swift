import SwiftUI

/// Usual Bot Desktop in the Share menu, as the Mac app's (`ShareView` in UsualUI): you pick a Bot or
/// room, the ones you message most first, add a message if you like, and Send. The app sends it,
/// without coming forward. Before it has left a list of Bots, it opens and asks who it's for.
struct ShareView: View {
    let items: [NSExtensionItem]
    let done: () -> Void
    let cancel: () -> Void

    private enum Phase: Equatable {
        case loading
        case picking
        case sending(String)
        case stopped(symbol: String, title: String, detail: String)
    }

    @State private var phase = Phase.loading
    @State private var content: SharedContent?
    @State private var roster: Roster?
    @State private var picked: String?
    @State private var note = ""

    var body: some View {
        VStack(spacing: 0) {
            header
            Divider()
            switch phase {
            case .loading: progress(String(localized: "Reading what you shared…"))
            case .picking: picker
            case .sending(let name): progress(String(localized: "Sending to \(name)…"))
            case .stopped(let symbol, let title, let detail): notice(symbol, title, detail)
            }
        }
        .frame(width: 400, height: 520)
        .task { await load() }
    }

    private var header: some View {
        HStack {
            if phase == .loading || phase == .picking {
                Button("Cancel") {
                    content?.discard()
                    cancel()
                }
                .keyboardShortcut(.cancelAction)
            }
            Spacer()
            if phase == .picking {
                Button("Send") { Task { await send() } }
                    .fontWeight(.semibold)
                    .keyboardShortcut(.defaultAction)
                    .disabled(pickedChat == nil)
            } else if case .stopped = phase {
                Button("Done", action: cancel).fontWeight(.semibold).keyboardShortcut(.defaultAction)
            }
        }
        .overlay { Text("Usual Bot Desktop").font(.headline).accessibilityAddTraits(.isHeader) }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
    }

    // MARK: - Picking

    private var pickedChat: Roster.Chat? { roster?.chats.first { $0.id == picked } }

    private var picker: some View {
        Form {
            Section {
                Label(summary, systemImage: symbol).font(.subheadline.weight(.medium)).lineLimit(3)
                ForEach(content?.problems ?? [], id: \.self) { problem in
                    Label(problem, systemImage: "exclamationmark.triangle").font(.footnote).foregroundStyle(.orange)
                }
                TextField("Add a message", text: $note, axis: .vertical).lineLimit(1...5)
            }
            Section {
                ForEach(roster?.mostMessagedFirst ?? []) { row($0) }
            } header: {
                Text("Send to")
            } footer: {
                if let chat = pickedChat { Text("It goes to \(chat.name) as a message.") }
            }
        }
        .formStyle(.grouped)
    }

    private func row(_ chat: Roster.Chat) -> some View {
        // Rooms take text only, like the room's message box.
        let isRefused = chat.isRoom && !(content?.files.isEmpty ?? true)
        return Button {
            picked = chat.id
        } label: {
            HStack(spacing: 10) {
                ChatPicture(chat)
                VStack(alignment: .leading, spacing: 1) {
                    Text(chat.name)
                    if isRefused {
                        Text("Rooms take text and links only. Pick a Bot to send files.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 8)
                if chat.id == picked { Image(systemName: "checkmark").fontWeight(.semibold) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isRefused)
        .accessibilityAddTraits(chat.id == picked ? .isSelected : [])
    }

    private var summary: String {
        guard let content else { return "" }
        if let first = content.files.first {
            return content.files.count == 1 ? first : String(localized: "\(first) and \(content.files.count - 1) more")
        }
        let line = content.message.replacingOccurrences(of: "\n", with: " ")
        return line.count > 80 ? String(line.prefix(80)) + "…" : line
    }

    private var symbol: String {
        guard let content, content.files.isEmpty else { return content?.files.count == 1 ? "doc" : "doc.on.doc" }
        return content.hasLinks ? "link" : "text.alignleft"
    }

    // MARK: - What happened

    private func progress(_ title: String) -> some View {
        VStack(spacing: 14) {
            ProgressView()
            Text(title).font(.headline)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func notice(_ symbol: String, _ title: String, _ detail: String) -> some View {
        VStack(spacing: 10) {
            Image(systemName: symbol).font(.system(size: 34)).foregroundStyle(.secondary).accessibilityHidden(true)
            Text(title).font(.headline)
            Text(detail).font(.subheadline).foregroundStyle(.secondary)
        }
        .multilineTextAlignment(.center)
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func stop(_ symbol: String, _ title: String, _ detail: String) {
        content?.discard()
        phase = .stopped(symbol: symbol, title: title, detail: detail)
        AccessibilityNotification.Announcement(title).post()
    }

    // MARK: - Steps

    private func load() async {
        guard phase == .loading else { return }
        do {
            var content = try SharedContent()
            await content.add(items)
            self.content = content
        } catch {
            return stop("exclamationmark.triangle", String(localized: "Couldn’t share it"), error.localizedDescription)
        }
        guard let content, !content.isEmpty else {
            let problems = content?.problems.joined(separator: " ") ?? ""
            return stop(
                "square.and.arrow.up.trianglebadge.exclamationmark", String(localized: "Nothing to share"),
                problems.isEmpty ? String(localized: "Usual Bot takes text, web links, images and files.") : problems)
        }
        guard let roster = Roster.read(), roster.signedIn, !roster.chats.isEmpty else {
            // No list yet: the app asks who it's for.
            return await leave(for: nil, bringForward: true)
        }
        self.roster = roster
        phase = .picking
    }

    private func send() async {
        guard let roster, let chat = pickedChat else { return }
        phase = .sending(chat.name)
        await leave(
            for: SharedContent.Target(chat: chat.id, name: chat.name, gateway: roster.gateway), bringForward: false)
    }

    private func leave(for target: SharedContent.Target?, bringForward: Bool) async {
        do {
            try content?.leave(for: target, note: note)
        } catch {
            return stop("exclamationmark.triangle", String(localized: "Couldn’t share it"), error.localizedDescription)
        }
        guard await SharedFolder.tellApp(bringForward: bringForward) else {
            return stop(
                "exclamationmark.triangle", String(localized: "Usual Bot Desktop didn’t open"),
                String(localized: "Nothing was sent. Open it, then share again."))
        }
        done()
    }
}
