import HermesKit
import QuickLook
import SwiftUI

#if os(macOS)
    import AppKit
#endif

extension EnvironmentValues {
    /// Opens the Library; `nil` where there's none, such as the ⌥Space panel.
    @Entry var openLibrary: (() -> Void)?
}

/// Opens the Library: in the Mac sidebar's footer and the iPhone chat list's bar. Nothing where
/// there's no Library.
struct LibraryButton: View {
    @Environment(\.openLibrary) private var openLibrary

    var body: some View {
        if let openLibrary {
            Button("Library", systemImage: "photo.on.rectangle.angled", action: openLibrary)
                .labelStyle(.iconOnly)
                #if os(macOS)
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: 32, height: 32)
                    .tip("Library: files, images and links from your chats", shortcut: .library.spoken())
                #endif
                .accessibilityHint(Text("Files, images and links from your chats"))
        }
    }
}

/// How the Library reads the app model.
struct LibraryReading {
    /// Everything, newest first. Costs a pass over every chat, so it's called only when `revision`
    /// moves, never from `body`.
    var contents: () -> LibraryContents
    /// Changes whenever `contents` would; cheap enough for `body`.
    var revision: () -> Int
    /// A room file's bytes, from the gateway.
    var roomFile: @MainActor (LibraryItem) async throws -> Data
    /// One chat's or room's pictures, oldest first, for the picture viewer.
    var pictures: (Contact.ID) -> [LibraryItem] = { _ in [] }
}

/// Every file, image and link from your chats and rooms, newest first: filter by kind and chat,
/// search by name, open or Quick Look each, and Show in Chat jumps to its message. Built from
/// what this device holds, and says so when that isn't everything.
struct LibraryView: View {
    let reading: LibraryReading
    /// The listed chats and rooms. Items in others, such as a hidden Bot's, aren't shown.
    let contacts: [Contact]
    let showInChat: (LibraryItem) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.media) private var store
    @State private var kind: LibraryItem.Kind?
    @State private var chat: Contact.ID?
    @State private var query = ""
    @State private var selection: Set<LibraryItem.ID> = []
    /// The local copy Quick Look shows.
    @State private var preview: URL?
    @State private var opening: LibraryItem.ID?
    @State private var openTask: Task<Void, Never>?
    @State private var problem: String?
    /// What the Library holds, built away from `body` each time the chats change (`rebuild`).
    @State private var held = LibraryContents()
    @State private var isBuilt = false

    var body: some View {
        let byID = Dictionary(contacts.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let listed = held.items.filter { byID[$0.contactID] != nil }
        let shown = listed.filter { item in
            (kind == nil || item.kind == kind) && (chat == nil || item.contactID == chat) && item.matches(query)
        }
        NavigationStack {
            List(selection: $selection) {
                if let note = note(held, names: byID) {
                    Section {
                        Text(verbatim: note)
                            .scaledFont(size: 12.5)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                }
                Section {
                    ForEach(shown) { item in
                        if let contact = byID[item.contactID] {
                            LibraryRow(
                                item: item, chat: contact, opening: opening == item.id, roomFile: reading.roomFile
                            )
                            .accessibilityActions { actions(for: item) }
                        }
                    }
                }
            }
            .contextMenu(forSelectionType: LibraryItem.ID.self) { ids in
                if let item = single(ids, in: shown) { actions(for: item) }
            } primaryAction: { ids in
                if let item = single(ids, in: shown) { open(item) }
            }
            #if os(macOS)
                // Space for Quick Look, as in the Finder.
                .onKeyPress(.space) {
                    guard let item = single(selection, in: shown), item.kind != .link else { return .ignored }
                    quickLook(item)
                    return .handled
                }
            #endif
            .overlay {
                if isBuilt {
                    empty(listed: listed, shown: shown)
                } else {
                    ProgressView().controlSize(.small)
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) { filters(listed) }
            .safeAreaInset(edge: .bottom, spacing: 0) { problemLine }
            .searchable(text: $query, prompt: Text("Search names and links"))
            .navigationTitle("Library")
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .clickable()
                        .keyboardShortcut(.cancelAction)
                }
            }
            .quickLookPreview($preview)
        }
        .tint(Theme.ink)
        #if os(macOS)
            .zoomedFrame(width: 620, height: 600)
        #endif
        .task(id: reading.revision()) { await rebuild() }
        .onDisappear { openTask?.cancel() }
    }

    /// Reads the Library again after the chats changed. A reply arriving changes them many times
    /// a second, so this waits for a pause first; the first read doesn't wait.
    private func rebuild() async {
        if isBuilt {
            guard (try? await Task.sleep(for: .milliseconds(400))) != nil else { return }
        }
        held = reading.contents()
        isBuilt = true
    }

    // MARK: - Parts

    /// Kind on the left, chat on the right.
    private func filters(_ listed: [LibraryItem]) -> some View {
        HStack(spacing: 12) {
            Picker("Kind", selection: $kind) {
                Text("All").tag(LibraryItem.Kind?.none)
                Text("Images").tag(LibraryItem.Kind?.some(.image))
                Text("Files").tag(LibraryItem.Kind?.some(.file))
                Text("Links").tag(LibraryItem.Kind?.some(.link))
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
            Spacer(minLength: 0)
            Picker("Chat", selection: $chat) {
                Text("All Chats").tag(Contact.ID?.none)
                ForEach(chats(in: listed)) { contact in
                    Text(contact.name).tag(Contact.ID?.some(contact.id))
                }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .fixedSize()
            .accessibilityLabel(Text("Chat"))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
    }

    @ViewBuilder private var problemLine: some View {
        if let problem {
            HStack(spacing: 8) {
                Text(verbatim: problem)
                Spacer(minLength: 0)
                Button("Dismiss", systemImage: "xmark") { self.problem = nil }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable(.borderless))
                    .macTip("Dismiss", hint: false)
            }
            .scaledFont(size: 12.5)
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(.bar)
            .accessibilityElement(children: .contain)
        }
    }

    @ViewBuilder private func empty(listed: [LibraryItem], shown: [LibraryItem]) -> some View {
        if listed.isEmpty {
            ContentUnavailableView(
                "Nothing Here Yet", systemImage: "photo.on.rectangle.angled",
                description: Text("Files, images and links from your chats and rooms show here."))
        } else if shown.isEmpty, !query.trimmingCharacters(in: .whitespaces).isEmpty {
            ContentUnavailableView.search(text: query)
        } else if shown.isEmpty {
            ContentUnavailableView(
                "No Matches", systemImage: "line.3.horizontal.decrease",
                description: Text("Nothing here matches. Choose All or All Chats to see more."))
        }
    }

    /// What isn't here: everything older while offline, or the chats not loaded in full.
    private func note(_ contents: LibraryContents, names: [Contact.ID: Contact]) -> String? {
        if contents.isOffline {
            return String(
                localized:
                    "Not connected, so this shows only what's on this device. Older files and links come back when you're online."
            )
        }
        let partial = contents.partial.filter { chat == nil || $0 == chat }.compactMap { names[$0]?.name }
        guard !partial.isEmpty else { return nil }
        let list = partial.formatted(.list(type: .and))
        return String(
            localized:
                "Older messages in \(list) aren't loaded on this device yet, so their older files and links aren't here."
        )
    }

    /// The chats and rooms with something in the Library, by name.
    private func chats(in listed: [LibraryItem]) -> [Contact] {
        let ids = Set(listed.map(\.contactID))
        return contacts.filter { ids.contains($0.id) }.sorted {
            $0.name.localizedStandardCompare($1.name) == .orderedAscending
        }
    }

    /// The one item chosen; `nil` for none or several.
    private func single(_ ids: Set<LibraryItem.ID>, in shown: [LibraryItem]) -> LibraryItem? {
        guard ids.count == 1, let id = ids.first else { return nil }
        return shown.first { $0.id == id }
    }

    // MARK: - Actions

    /// The context menu's items, which VoiceOver gets as actions too.
    @ViewBuilder private func actions(for item: LibraryItem) -> some View {
        if case .web(let url) = item.source, item.kind == .link {
            Button("Open Link", systemImage: "safari") { openURL(url) }
            Button("Copy Link", systemImage: "doc.on.doc") { Clipboard.copy(url.absoluteString) }
            ShareLink(item: url)
        } else {
            #if os(macOS)
                Button("Open", systemImage: "arrow.up.forward.app") { open(item) }
            #endif
            Button("Quick Look", systemImage: "eye") { quickLook(item) }
        }
        Button("Show in Chat", systemImage: "text.bubble") { showInChat(item) }
    }

    /// Double-click on the Mac, tap on iPhone: a link opens in the browser; a file opens in its
    /// app on the Mac, and in Quick Look on iPhone, which has Share and Save to Files.
    private func open(_ item: LibraryItem) {
        if case .web(let url) = item.source, item.kind == .link {
            openURL(url)
            return
        }
        #if os(macOS)
            fetch(item) { _ = NSWorkspace.shared.open($0) }
        #else
            quickLook(item)
        #endif
    }

    private func quickLook(_ item: LibraryItem) {
        fetch(item) { preview = $0 }
    }

    /// Brings the file down to this device, then hands it on. One at a time: another replaces it.
    private func fetch(_ item: LibraryItem, then use: @escaping @MainActor (URL) -> Void) {
        openTask?.cancel()
        problem = nil
        opening = item.id
        openTask = Task {
            do {
                let url = try await localCopy(of: item)
                guard !Task.isCancelled else { return }
                opening = nil
                use(url)
            } catch is CancellationError {
                // Another item took its place.
            } catch {
                guard !Task.isCancelled else { return }
                opening = nil
                problem = String(localized: "Couldn't open \(item.title): \(AppModel.describe(error))")
            }
        }
    }

    private func localCopy(of item: LibraryItem) async throws -> URL {
        if item.roomFile != nil {
            guard let file = MediaLoading.temporaryFile(try await reading.roomFile(item), name: item.title) else {
                throw GatewayError.invalidResponse
            }
            return file
        }
        switch item.source {
        case .gateway(let path):
            guard let store, let profile = item.profile else { throw GatewayError.disconnected }
            return try await store.localFile(at: path, profile: profile)
        case .web(let url):
            let data = try await MediaLoading.data(item.source, store: store, profile: nil)
            let name = url.lastPathComponent.isEmpty ? item.title : url.lastPathComponent
            guard let file = MediaLoading.temporaryFile(data, name: name) else { throw GatewayError.invalidResponse }
            return file
        }
    }
}
