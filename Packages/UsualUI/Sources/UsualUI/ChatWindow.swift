import Foundation
import HermesKit
import SwiftUI

/// Which chat a Mac window of its own shows (`ChatWindow`): the chat, and the gateway it's on, as
/// every gateway has a `default`. Saved with the window, so macOS reopens it after a relaunch.
public struct ChatWindowID: Codable, Hashable, Sendable {
    public let gateway: SavedGateway.ID
    public let chat: Contact.ID

    public init(gateway: SavedGateway.ID, chat: Contact.ID) {
        self.gateway = gateway
        self.chat = chat
    }

    /// The window group's ID.
    public static let scene = "chat"
}

extension EnvironmentValues {
    /// Inside a chat's window of its own (`ChatWindow`).
    @Entry var isOwnChatWindow = false
}

extension View {
    /// What every window's chats read from the app model: media, pictures, voice, drafts and the
    /// link's state.
    func modelEnvironment(_ model: AppModel) -> some View {
        environment(\.media, model.media)
            .environment(\.trackedLinks, model.trackedLinks)
            .environment(\.botPictures, model.pictures)
            .environment(\.voiceLive, model.voiceLive)
            .environment(\.transcriber, model.transcriber)
            .environment(\.speaker, model.speaker)
            .environment(\.screens, model)
            .environment(\.allowRules, AllowRules { model.allowed(for: $0) })
            .environment(\.modelSetup, model.modelSetup)
            .environment(\.drafts, model.drafts)
            .environment(\.gatewayOnline, model.isOnline)
            .environment(\.pushSettings, model.push)
            .environment(\.botPausing, BotPausing(model))
            .environment(\.linkStatus, model.linkStatus)
            .environment(\.linkRetry, LinkRetry { model.reconnect() })
            .environment(\.callLinkHold, CallLinkHold(begin: { model.beginCall() }, end: { model.endCall() }))
    }
}

extension LibraryReading {
    /// What every window's Library and picture viewer read, from `model`.
    @MainActor init(_ model: AppModel) {
        self.init(
            contents: { model.library() }, revision: { model.libraryRevision() },
            roomFile: { try await model.libraryData($0) }, pictures: { model.pictures(in: $0) })
    }
}

extension ChatLinking {
    /// Links from `model`; on the Mac, `openWindow` opens a chat in a window of its own.
    @MainActor init(_ model: AppModel, openWindow: ((ChatWindowID) -> Void)? = nil) {
        link = { [weak model] chat, item in model?.link(to: chat, message: item) }
        if let openWindow {
            self.openWindow = { [weak model] chat in
                guard let gateway = model?.activeGateway?.id else { return }
                openWindow(ChatWindowID(gateway: gateway, chat: chat))
            }
        }
    }
}

#if os(macOS)
    /// One chat or room in a Mac window of its own: just the conversation and the message box,
    /// no sidebar. It's the same chat as in the main window, so the two stay in step: the draft is
    /// one, and each keeps its own place in the conversation. Closing it leaves the main window be.
    public struct ChatWindow: View {
        @Bindable var model: AppModel
        let id: ChatWindowID
        /// Brings the main window forward, for what this one opens there.
        let showMainWindow: () -> Void

        @Environment(\.openWindow) private var openWindow
        /// This window, to the model: which chat it shows, and whether you're at it.
        @State private var token = UUID().uuidString
        @State private var isLooking = false
        /// The picture viewer is open over this window, and takes the keys.
        @State private var showsPicture = false
        /// A message the picture viewer's Show in Chat asked for, until the chat has scrolled to it.
        @State private var jump: MessageJump?
        /// This is the window in front, whose chat the push plugin hears you're reading.
        @Environment(\.appearsActive) private var appearsActive
        /// A table is open over this window, and takes the keys.
        @State private var showsTable = false

        public init(model: AppModel, id: ChatWindowID, showMainWindow: @escaping () -> Void) {
            self.model = model
            self.id = id
            self.showMainWindow = showMainWindow
        }

        public var body: some View {
            // A container that stays put while `content` switches from the spinner to the chat:
            // the branch going would otherwise take its `onDisappear`, and the window's place in
            // `windowChats`, with it.
            ZStack { content }
                // Pictures open over this window, among the chat's others, as in the main one.
                .pictureViewer(
                    library: LibraryReading(model),
                    chatName: { chat in contactName(chat) },
                    isShown: $showsPicture
                ) { chat, itemID in
                    jump = MessageJump(contactID: chat, itemID: itemID)
                }
                .environment(\.messageBoxTakesTyping, !showsPicture && !showsTable)
                .environment(\.viewerCoversWindow, showsPicture || showsTable)
                .modelEnvironment(model)
                .environment(\.chatLinking, linking)
                .environment(\.readMarking, ReadMarking(model))
                .environment(
                    \.botDirectory,
                    BotDirectory(contacts: (model.sidebarContacts + model.hiddenBots).filter { $0.kind == .agent }) {
                        openInMain($0)
                    }
                )
                // What plays here is this window's: leaving a chat in the main window doesn't stop it.
                .environment(\.playbackScope, scope)
                .chatLinkCommand(contact?.id, linking: linking, inOwnWindow: true)
                .environment(\.isOwnChatWindow, true)
                // Tables open over this window, as in the main one.
                .tableViewer(isShown: $showsTable)
                // The window's title, in the Window menu and Mission Control: the Bot's or room's name.
                .navigationTitle(contact?.name ?? String(localized: "Chat"))
                .tracksLooking($isLooking)
                .onChange(of: isLooking, initial: true) { report() }
                .onChange(of: contact?.id) { report() }
                .onChange(of: appearsActive, initial: true) { _, isKey in
                    model.setKeyWindow(isKey, window: token)
                }
                .task {
                    // macOS reopened this window at launch without the main one, which is where the
                    // sign-in is read: that opens too, once restoring has had a moment to bring it.
                    try? await Task.sleep(for: .seconds(1))
                    let hasMain = NSApp.windows.contains { $0.identifier?.rawValue.hasPrefix("main") == true }
                    if model.isRestoring || !model.isSignedIn, !hasMain { showMainWindow() }
                }
                .onDisappear {
                    model.windowShows(nil, window: token)
                    model.setWindowFocused(false, window: token)
                    model.setKeyWindow(false, window: token)
                    MediaPlayback.shared.stop(in: scope)
                    ReadAloud.shared.stop(in: scope)
                }
                // Inside `appPreferences()`, so the sheet has the window's zoom.
                .asksHermes(model: model)
                .appPreferences()
        }

        private var scope: String { "chat-window-\(token)" }

        private func report() {
            model.windowShows(isLooking ? contact?.id : nil, window: token)
            model.setWindowFocused(isLooking, window: token)
        }

        private var linking: ChatLinking {
            ChatLinking(model) { openWindow(id: ChatWindowID.scene, value: $0) }
        }

        /// The chat, on the gateway in use; a renamed Bot keeps its window.
        private var contact: Contact? {
            guard isOnItsGateway else { return nil }
            let chat = model.currentID(for: id.chat)
            return (model.sidebarContacts + model.hiddenBots).first { $0.id == chat }
        }

        private var isOnItsGateway: Bool { model.isSignedIn && model.activeGateway?.id == id.gateway }

        @ViewBuilder private var content: some View {
            if let contact, let room = model.room(for: contact) {
                RoomPane(
                    contact: contact, members: members(of: contact), room: room,
                    agents: Dictionary(
                        (model.contacts + model.hiddenBots).filter { $0.kind == .agent }.map { ($0.id, $0) },
                        uniquingKeysWith: { first, _ in first }),
                    hidden: Set(model.hiddenBots.map(\.id)),
                    skills: { $0.kind == .agent ? model.skills(for: $0) : nil }, planLimits: model.planLimits,
                    jump: jump, jumped: { jump = nil })
            } else if let contact, contact.kind == .agent {
                ThreadPane(
                    contact: contact, members: [], thread: model.thread(for: contact),
                    open: { model.openThread(for: contact) }, jump: jump, jumped: { jump = nil }
                )
                // Files open beside the chat, as in the main window; there's no profile to make way for.
                .fileViewer(in: contact.id, otherPanel: .constant(false))
            } else {
                unavailable.paneChrome()
            }
        }

        /// Why there's no chat to show, and the way to one.
        @ViewBuilder private var unavailable: some View {
            if !model.isSignedIn {
                ContentUnavailableView {
                    Label("Not signed in", systemImage: "bubble.left.and.bubble.right")
                } description: {
                    Text("Sign in to your gateway in the main window, and this chat comes back.")
                } actions: {
                    Button("Open Usual Bot", action: showMainWindow)
                }
            } else if !isOnItsGateway {
                if let gateway = model.gateways.first(where: { $0.id == id.gateway }) {
                    ContentUnavailableView {
                        Label("On \(gateway.displayName)", systemImage: "arrow.left.arrow.right")
                    } description: {
                        Text("This chat is on another gateway than the one in use.")
                    } actions: {
                        Button("Switch to \(gateway.displayName)") { model.switchTo(gateway.id) }
                    }
                } else {
                    ContentUnavailableView(
                        "Gateway removed", systemImage: "xmark.circle",
                        description: Text("This chat's gateway isn't added on this Mac any more. Close the window."))
                }
            } else if model.contacts.isEmpty {
                ProgressView()
            } else {
                ContentUnavailableView(
                    "No longer on the gateway", systemImage: "bubble.left.and.bubble.right",
                    description: Text("This chat was deleted or hidden. Close the window."))
            }
        }

        private func members(of contact: Contact) -> [Contact] {
            let byID = Dictionary(
                (model.sidebarContacts + model.hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            return ContactList.members(of: contact, in: byID)
        }

        private func contactName(_ chat: Contact.ID) -> String {
            (model.sidebarContacts + model.hiddenBots).first { $0.id == chat }?.name ?? ""
        }

        /// A Bot named in this chat opens in the main window.
        private func openInMain(_ chat: Contact.ID) {
            model.requestedContactID = chat
            showMainWindow()
        }
    }
#endif
