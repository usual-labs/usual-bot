import Foundation
import HermesKit
import SwiftUI

/// The main window: the connect screen until signed in, then contacts and the selected thread.
public struct RootView<ConnectOptions: View, GatewayMenu: View>: View {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter
    /// Settings on the connect screen, between the address and Sign In.
    let connectOptions: () -> ConnectOptions
    /// More controls for Settings' Gateway page on iPhone, such as Tailscale. The Mac has none.
    let gatewayMenu: () -> GatewayMenu
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    @Environment(\.colorScheme) private var colorScheme
    #if os(macOS)
        @Environment(\.openSettings) private var openSettings
        @Environment(\.openWindow) private var openWindow
        /// The plugin, browser and computer, from Usual Bot › Plugins….
        @State private var showsPlugins = false
        @State private var pluginChecks = 0
        /// What the Plugins sheet asked Hermes, opened once the sheet has gone: the Mac shows one
        /// sheet at a time from here.
        @State private var pluginsRequest: String?
    #else
        @State private var showsSettings = false
    #endif
    public init(
        model: AppModel, presenter: any SignInPresenter,
        @ViewBuilder connectOptions: @escaping () -> ConnectOptions,
        @ViewBuilder gatewayMenu: @escaping () -> GatewayMenu
    ) {
        self.model = model
        self.presenter = presenter
        self.connectOptions = connectOptions
        self.gatewayMenu = gatewayMenu
    }

    public var body: some View {
        Group { content }
            // A scanned code or `usualbot://setup` link asks here, signed in or not.
            .setupConfirmation(model: model, presenter: presenter)
            // The chat list's lines follow the view at once (`AppModel.isAdvancedView`).
            .onChange(of: advanced, initial: true) { model.isAdvancedView = advanced }
            .onChange(of: colorScheme, initial: true) {
                Trace.verbose("ui.appearance", "scheme=\(colorScheme == .dark ? "dark" : "light")")
            }
            .diagnosticsZoom()
            #if os(iOS)
                // The iPhone shortcut's word that it's noted: over whatever is showing.
                .diagnosticsNote(model.markedMoments)
            #endif
            #if os(macOS)
                // Inside `appPreferences()`, so it has the window's zoom and pointing hands.
                .diagnosticsSheet("plugins", isOn: showsPlugins)
                .sheet(
                    isPresented: $showsPlugins,
                    onDismiss: {
                        guard let request = pluginsRequest else { return }
                        pluginsRequest = nil
                        model.askHermes(request)
                    }
                ) {
                    SheetForm(
                        title: Text("Plugins"), action: SheetAction(title: "Done") { showsPlugins = false },
                        extra: { Button("Check Again") { pluginChecks += 1 } }
                    ) {
                        Form {
                            PluginsSettings(model: model, checks: pluginChecks) { request in
                                pluginsRequest = request
                                showsPlugins = false
                            }
                        }
                    }
                    .zoomedFrame(width: 520, height: 400)
                }
            #endif
            #if os(macOS)
                // Usual Bot › Plugins…
                .onChange(of: model.requestedPlugins, initial: true) { _, asked in
                    guard asked else { return }
                    model.requestedPlugins = false
                    showsPlugins = true
                }
            #endif
            #if os(macOS) && DEBUG
                // USUALBOT_OPEN_PLUGINS=1 opens the Plugins sheet shortly after sign-in, for screenshots.
                .task(id: model.isSignedIn) {
                    guard model.isSignedIn, ProcessInfo.processInfo.environment["USUALBOT_OPEN_PLUGINS"] == "1"
                    else { return }
                    try? await Task.sleep(for: .seconds(2))
                    if !Task.isCancelled { showsPlugins = true }
                }
            #endif
            #if DEBUG
                // USUALBOT_OPEN_SETTINGS=voice opens Settings on Voice, for stills.
                .task(id: model.isSignedIn) {
                    guard model.isSignedIn,
                        ProcessInfo.processInfo.environment["USUALBOT_OPEN_SETTINGS"] == "voice"
                    else { return }
                    showSettings()
                }
            #endif
            // After a gateway's first sign-in here (`AppModel.youreIn`).
            .sheet(isPresented: youreIn) {
                YoureInSheet(model: model) { model.youreIn = nil }
                    .environment(\.botPictures, model.pictures)
                    #if os(macOS)
                        .zoomedFrame(width: 440, height: 560)
                    #endif
            }
            // "I'm new", once Hermes is connected (`AppModel.requestedFirstBot`).
            .sheet(isPresented: firstBot) {
                FirstBotSheet(model: model)
            }
            // Inside `appPreferences()`, so the sheet has the window's zoom. On iPhone, Settings
            // shows it while it's up.
            #if os(iOS)
                .asksHermes(model: model, isActive: !showsSettings)
            #else
                .asksHermes(model: model)
            #endif
            // File › Bring Over from Another Bot…, the Welcome, and "<Names> are here".
            .bringsOver(model: model)
            .appPreferences()
            // iPhone's cover is a window of its own above this one (`LockCover` in the app), so
            // this only tells what's beneath that it isn't seen.
            .environment(\.appIsLocked, model.lock.isLocked)
            #if os(iOS)
                // VoiceOver can move between windows: the cover's is modal only within its own.
                .accessibilityHidden(model.lock.isLocked)
            #endif
            // Errors' Report links: the Report a Problem window on the Mac, a sheet on iPhone.
            .reportsProblems(model: model)
            #if os(iOS)
                .diagnosticsSheet("settings", isOn: showsSettings)
                .sheet(isPresented: $showsSettings) {
                    // The gateway menu's items, such as Tailscale, live on Settings' Gateway page.
                    SettingsView(model: model, connectionControls: AnyView(gatewayMenu()))
                }
                .overlay(alignment: .topTrailing) {
                    if case .signedOut = model.session, !model.isRestoring {
                        // 8 pt from the top, so it centres on Back's row in the first-run screens.
                        settingsButton.padding(.horizontal, 16).padding(.top, 8)
                    }
                }
            #endif
    }

    @ViewBuilder private var content: some View {
        switch model.session {
        case .signedOut where model.isRestoring:
            SplashView()
        case .signedOut, .signingIn:
            if model.returnGatewayID != nil {
                // Add Gateway, or signing in again with another gateway to go back to: the address screen.
                ConnectView(model: model, presenter: presenter, options: connectOptions)
            } else {
                FirstRunFlow(model: model, presenter: presenter, options: connectOptions)
            }
        case .signedIn(let gateway):
            ContactsSplitView(
                contacts: model.sidebarContacts, sections: model.sections, hiddenBots: model.hiddenBots,
                emptyText: model.link.emptyListText,
                tryAgain: model.link.offersTryAgain ? { model.reconnect() } : nil,
                thread: { $0.kind == .agent ? model.thread(for: $0) : nil },
                markedMoments: model.markedMoments,
                room: { model.room(for: $0) },
                skills: { $0.kind == .agent ? model.skills(for: $0) : nil },
                open: { model.openThread(for: $0) },
                select: { model.visibleContactID = $0 },
                focused: { model.setWindowFocused($0) },
                settings: showSettings,
                requested: model.requestedContactID,
                openedRequested: { model.requestedContactID = nil },
                requestedMessage: model.requestedMessage,
                openedRequestedMessage: { model.requestedMessage = nil },
                linkNotice: model.linkNotice,
                dismissLinkNotice: { model.linkNotice = nil },
                requestedFile: model.requestedFile,
                openedRequestedFile: { model.requestedFile = nil },
                createRoom: { try await model.createRoom(named: $0, agents: $1, routing: $2, lead: $3) },
                newRoomRouting: { await model.newRoomRouting() },
                roomsUnavailable: model.roomEditingUnavailable,
                saveRoomSettings: { try await model.saveRoomSettings($0, $1) },
                updateRoomMembers: { try await model.updateRoomMembers($0, to: $1) },
                renameRoom: { try await model.renameRoom($0, to: $1) },
                deleteRoom: { try await model.deleteRoom($0) },
                botEditing: BotEditing(model),
                readMarking: ReadMarking(model),
                chatSnoozing: ChatSnoozing(model),
                currentID: { model.currentID(for: $0) },
                search: MessageSearching(
                    hits: { model.searchMessages($0) }, status: { model.messageSearchStatus($0) },
                    lookUp: { model.lookUpMessages($0) }, locate: { await model.locate($0) },
                    loadedLinked: { model.loadedItem(for: $0) }, locateLinked: { await model.locate($0) }),
                library: LibraryReading(model),
                profile: { contact, close in
                    guard contact.kind == .agent else { return nil }
                    return ProfilePanel(
                        contact: contact, routines: model.routines(for: contact), skills: model.skills(for: contact),
                        apps: model.apps(for: contact), connectors: model.connectors(for: contact),
                        vault: model.vault(for: contact), allowed: model.allowed(for: contact),
                        phone: model.phone, askHermes: { model.askHermes($0) }, gateway: gateway,
                        link: model.link,
                        gatewayDetails: model.gatewayDetails, loadGatewayDetails: { await model.loadGatewayDetails() },
                        thread: model.thread(for: contact), library: LibraryReading(model), close: close)
                },
                update: model.update, planLimits: model.planLimits,
                routineGroups: { model.routineGroups },
                inbox: model.inbox, refreshInbox: { await model.refreshInbox() },
                requestedInbox: $model.requestedInbox
            ) { compact in
                #if os(macOS)
                    SidebarFooter(model: model, gateway: gateway, compact: compact, showSettings: showSettings)
                #else
                    // As in Grok's phone app, one round button; the gateway's state is its dot, and
                    // the rest of it is at the top of Settings.
                    phoneSettingsButton
                #endif
            }
            .modelEnvironment(model)
            .environment(\.chatLinking, chatLinking)
            .environment(
                \.waitingEntry,
                WaitingEntry(count: WaitingOnYou.rows(in: model).count) { model.requestedWaiting = true }
            )
            #if os(macOS)
                // A routine result's notification: the Routines window, on its Inbox.
                .onChange(of: model.requestedInbox, initial: true) { _, asked in
                    guard asked else { return }
                    model.requestedInbox = false
                    UserDefaults.standard.set(AllRoutinesView.Mode.inbox.rawValue, forKey: AllRoutinesView.Mode.key)
                    openWindow(id: RoutinesWindow.id)
                }
            #endif
            // From the top of the list of chats, a `usualbot://waiting` link, the app icon or a widget.
            .diagnosticsSheet("waiting", isOn: model.requestedWaiting)
            .sheet(isPresented: $model.requestedWaiting) {
                WaitingSheet(
                    model: model,
                    openChat: { id in
                        model.requestedWaiting = false
                        model.requestedContactID = id
                    }, close: { model.requestedWaiting = false })
            }
            .sheet(
                item: Binding(
                    get: { model.sharedItem },
                    set: { if $0 == nil { model.putOffShared() } })
            ) { item in
                SharedItemSheet(
                    item: item, contacts: model.shareTargets, hiddenBots: model.hiddenBots,
                    put: { model.putShared(item, in: $0) }, discard: { model.discardShared(item) },
                    close: { model.putOffShared() }
                )
                .environment(\.botPictures, model.pictures)
            }
            #if os(iOS)
                // The app icon's New Message, or a `usualbot://new` link. The Mac opens the ⌥Space panel.
                .diagnosticsSheet("new_message", isOn: model.requestedNewMessage)
                .sheet(isPresented: $model.requestedNewMessage) {
                    NewMessageSheet(
                        contacts: model.shareTargets, hiddenBots: model.hiddenBots,
                        pick: { contact in
                            model.requestedNewMessage = false
                            model.requestedContactID = contact.id
                        },
                        close: { model.requestedNewMessage = false }
                    )
                    .environment(\.botPictures, model.pictures)
                }
            #endif
            // Another gateway's chats start afresh: its own selection, search and panels.
            .id(model.activeGateway?.id)
        }
    }

    private var firstBot: Binding<Bool> {
        Binding(
            get: { model.requestedFirstBot && model.isSignedIn },
            set: { if !$0 { model.requestedFirstBot = false } })
    }

    private var youreIn: Binding<Bool> {
        Binding(
            get: { model.youreIn != nil && model.isSignedIn },
            set: { if !$0 { model.youreIn = nil } })
    }

    /// Copy Link, and on the Mac, chats in windows of their own (`ChatWindow`).
    private var chatLinking: ChatLinking {
        #if os(macOS)
            ChatLinking(model) { openWindow(id: ChatWindowID.scene, value: $0) }
        #else
            ChatLinking(model)
        #endif
    }

    private func showSettings() {
        #if os(macOS)
            openSettings()
        #else
            showsSettings = true
        #endif
    }

    #if os(iOS)
        /// Over the connect screen; signed in, Settings is the chat list's gear.
        private var settingsButton: some View {
            Button("Settings", systemImage: "gearshape", action: showSettings)
                .labelStyle(.iconOnly)
                // It floats over the connect screen.
                .buttonStyle(.clickable(.glass))
                .buttonBorderShape(.circle)
                .controlSize(.large)
                .tip("Settings", shortcut: .settings)
        }
    #endif

    #if os(iOS)
        /// A toolbar item, which the bar draws in glass; the gateway's state is its dot.
        private var phoneSettingsButton: some View {
            Button(action: showSettings) {
                Image(systemName: "gearshape")
                    .overlay(alignment: .topTrailing) {
                        if model.worthDoingCount > 0 {
                            Text(model.worthDoingCount > 99 ? "99+" : "\(model.worthDoingCount)")
                                .scaledFont(size: 10, weight: .semibold)
                                .monospacedDigit()
                                .foregroundStyle(Theme.findCurrentInk)
                                .padding(.horizontal, 3)
                                .zoomedFrame(minWidth: 15, minHeight: 15)
                                .background(Theme.updateDot, in: Capsule())
                                .offset(x: 6, y: -6)
                                .accessibilityHidden(true)
                        }
                    }
                    .overlay(alignment: .bottomTrailing) {
                        Circle()
                            .fill(model.link.dotColor)
                            .zoomedFrame(width: 8, height: 8)
                            .offset(x: 3, y: 3)
                    }
            }
            .accessibilityLabel(Text("Settings"))
            .accessibilityValue(Text(phoneSettingsValue))
        }

        /// "Connected", or "Connected, 1 thing worth doing" when the count shows. The quiet plugin
        /// update never makes the count appear.
        private var phoneSettingsValue: String {
            let status = model.link.statusText
            let count = model.worthDoingCount
            guard count > 0 else { return status }
            let phrase = String(AttributedString(localized: "^[\(count) thing](inflect: true) worth doing").characters)
            return "\(status), \(phrase)"
        }
    #endif
}

extension RootView where ConnectOptions == EmptyView, GatewayMenu == EmptyView {
    public init(model: AppModel, presenter: any SignInPresenter) {
        self.init(model: model, presenter: presenter, connectOptions: { EmptyView() }, gatewayMenu: { EmptyView() })
    }
}

/// Contacts on the left, the selected thread on the right. On iPhone the split view collapses
/// into a list that pushes the thread.
struct ContactsSplitView<Footer: View>: View {
    let contacts: [Contact]
    /// How the sidebar is grouped; `nil` lists everything together.
    var sections: SidebarSections?
    /// Not listed, but still in their rooms.
    var hiddenBots: [Contact] = []
    var emptyText = String(localized: "No Bots yet.")
    /// Shown under `emptyText` as Try Again, when there's something to try again.
    var tryAgain: (() -> Void)?
    var thread: (Contact) -> ChatThread? = { _ in nil }
    /// Help › Mark a Slow Moment's count, for its note over the chat (`AppModel.markedMoments`).
    var markedMoments = 0
    var room: (Contact) -> RoomThread? = { _ in nil }
    /// An agent's skills, for a room's `/` menu.
    var skills: (Contact) -> SkillList? = { _ in nil }
    var open: (Contact) -> Void = { _ in }
    /// Told which contact is on screen, so its replies don't count as unread.
    var select: (Contact.ID?) -> Void = { _ in }
    /// Told whether you're at this window. A chat in one you aren't at isn't being read.
    var focused: (Bool) -> Void = { _ in }
    var settings: () -> Void = {}
    /// A chat to open from outside the list, such as a tapped notification.
    var requested: Contact.ID?
    var openedRequested: () -> Void = {}
    /// A message to show, from a copied link (`ChatLink`), once its chat is open.
    var requestedMessage: MessageRequest?
    var openedRequestedMessage: () -> Void = {}
    /// Why a link couldn't be followed, until it's dismissed.
    var linkNotice: String?
    var dismissLinkNotice: () -> Void = {}
    /// A file to show beside its chat, from the ⌥Space panel.
    var requestedFile: FileRequest?
    var openedRequestedFile: () -> Void = {}
    /// Creates a room from a name and its agents and returns the room's ID; `nil` hides New Room.
    var createRoom: ((String, [Contact], RoomRouting, Contact?) async throws -> Contact.ID)?
    /// The ways of choosing who answers that a new room can start with.
    var newRoomRouting: () async -> [RoomRouting] = { [] }
    /// Why rooms can't be changed right now, such as being offline.
    var roomsUnavailable: String?
    var saveRoomSettings: (Contact, RoomSettings) async throws -> Void = { _, _ in }
    var updateRoomMembers: (Contact, [Contact]) async throws -> Void = { _, _ in }
    /// `nil` hides renaming and deleting rooms.
    var renameRoom: ((Contact, String) async throws -> Void)?
    var deleteRoom: ((Contact) async throws -> Void)?
    /// Making and changing Bots; `nil` hides New Bot and the Bot actions.
    var botEditing: BotEditing?
    /// Mark as Unread and Mark as Read on Bot Chats; `nil` hides them.
    var readMarking: ReadMarking?
    /// Snoozing chats on this device; `nil` hides it.
    var chatSnoozing: ChatSnoozing?
    /// A contact ID as it is now, after a Bot was renamed on the gateway.
    var currentID: (Contact.ID) -> Contact.ID = { $0 }
    /// Messages in every chat and room that match a search.
    var search = MessageSearching()
    /// The files, images and links in every chat and room; `nil` hides the Library.
    var library: LibraryReading?
    /// The profile panel for a contact, given a way to close it; `nil` when it has none.
    var profile: (Contact, @escaping () -> Void) -> ProfilePanel? = { _, _ in nil }
    /// Offers a newer TestFlight build below the list; not in the rail.
    var update: AppUpdate?
    /// Each Bot's subscription limits, for rooms' warnings.
    var planLimits: PlanLimitOverview?
    /// Every Bot's routines, for iPhone's Routines button; `nil` hides it. The Mac opens a window.
    var routineGroups: (() -> [RoutineGroup])?
    /// The Inbox for iPhone's Routines sheet, and its unread count on the button.
    var inbox: RoutineInbox?
    var refreshInbox: () async -> Void = {}
    /// Set by a result's notification: the Routines sheet opens on the Inbox.
    var requestedInbox: Binding<Bool> = .constant(false)
    /// Below the list; told whether the sidebar is the narrow window's rail.
    @ViewBuilder let footer: (_ compact: Bool) -> Footer

    @State private var showsNewRoom = false
    @State private var showsNewBot = false
    @State private var showsLibrary = false
    @State private var showsRoutines = false
    /// Filters the list by name or last message.
    @State private var query = ""
    /// The sidebar lists unread chats only (`UnreadFilter`), on this device.
    @AppStorage(UnreadFilter.key) private var unreadOnly = false
    #if os(iOS)
        /// The list's link pill, once the link has been down a moment. Waited for here: a bar item
        /// with nothing showing is never placed, so it couldn't wait for itself.
        @State private var listLinkNote: LinkNote?
        @Environment(\.linkStatus) private var linkStatus
    #endif
    #if os(macOS)
        /// The list's width as you left it: from the rail's 78 pt up to 380 pt.
        @AppStorage("sidebarWidth") private var listWidth = Double(Self.fullWidth)
        /// The width while you drag the sidebar's edge, and where the drag began.
        @State private var dragWidth: Double?
        @State private var dragStart: Double?
        /// The window's width lives outside the view's state: as state, every step of a resize
        /// rebuilt the whole window, toolbar included, and resizing lagged. Only what the width
        /// decides is state.
        @State private var windowWidth = WindowWidth()
        @State private var windowRoom = WindowRoom()
        /// The open profile or room panel's usual width; 0 with none. Unobserved: what it decides
        /// is state (`windowRoom`, and the window's minimum width in `RoomForPanel`), so opening a
        /// panel doesn't run this body.
        @State private var panelWidth = Unobserved<CGFloat>(0)
        @State private var showsPalette = false
        @State private var showsShortcuts = false
        /// Back and Forward through the chats you opened.
        /// Unobserved: the menu reads it as it will be once the chat shown is visited.
        @State private var history = Unobserved(ChatHistory())
        @AppStorage(Zoom.key) private var zoomLevel = Zoom.initialLevel(
            chatTextSize: UserDefaults.standard.integer(forKey: AppPreferences.textSizeKey))
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        /// ⌘ is held, so the sidebar shows which number opens each chat.
        @State private var commandHeld = false
        /// A call's settings are open, and may reach over the sidebar (`TrayPopUpShown`).
        @State private var trayPopUpShown = false
        /// The open chat, reopened at the next launch.
        @AppStorage(AppModel.selectedContactKey) private var selection: Contact.ID?
    #else
        @State private var selection: Contact.ID?
        @State private var showsProfile = false
    #endif
    /// Whether you're at the window. Not state the body reads: as that, every ⌘-Tab away and back
    /// ran the whole window's body before its next frame.
    @State private var looking = Unobserved(false)
    @Environment(\.pushSettings) private var pushSettings
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.botPausing) private var botPausing
    @Environment(\.chatLinking) private var chatLinking
    /// The open chat, for `leave`: the Bot menu that hides a Bot keeps the `botEditing` this view
    /// made before you opened the chat, and the selection read there was the chat open then.
    @State private var openChat = OpenChat()
    /// A message chosen from search, until its chat has scrolled to it.
    @State private var jump: MessageJump?
    /// The picture viewer is open, and takes the keys.
    @State private var showsPicture = false
    /// A table is open over the window, and takes the keys.
    @State private var showsTable = false
    /// Loading a chat to find a message the gateway found, or why it couldn't be shown.
    @State private var finding: FindingNotice.State?
    @State private var findingTask: Task<Void, Never>?
    @State private var findingContact: Contact.ID?

    var body: some View {
        content
            #if DEBUG && os(macOS)
                .standInActive()
            #endif
            .pictureViewer(
                library: library, chatName: { id in contacts.first { $0.id == id }?.name ?? "" },
                isShown: $showsPicture
            ) { contactID, itemID in
                stopFinding()
                jump = MessageJump(contactID: contactID, itemID: itemID)
                selection = contactID
            }
            .tableViewer(isShown: $showsTable)
            .tint(Theme.ink)
            .environment(\.roomEditing, roomEditing)
            .environment(\.readMarking, readMarking)
            .environment(\.chatSnoozing, chatSnoozing)
            .environment(
                \.botDirectory,
                BotDirectory(contacts: (contacts + hiddenBots).filter { $0.kind == .agent }) { selection = $0 }
            )
            .environment(
                \.botEditing,
                botEditing?.afterRemoving(leave)
            )
            .diagnosticsSheet("new_room", isOn: showsNewRoom)
            .sheet(isPresented: $showsNewRoom) {
                if let createRoom {
                    NewRoomSheet(agents: agents, create: createRoom, routings: newRoomRouting) { selection = $0 }
                }
            }
            .diagnosticsSheet("new_bot", isOn: showsNewBot)
            .sheet(isPresented: $showsNewBot) {
                if let botEditing {
                    NewBotSheet(editing: botEditing) { selection = $0 }
                }
            }
            .diagnosticsSheet("library", isOn: showsLibrary)
            .sheet(isPresented: $showsLibrary) {
                if let library {
                    LibraryView(reading: library, contacts: contacts, showInChat: showInChat)
                }
            }
            .environment(\.openLibrary, library.map { _ -> () -> Void in { showsLibrary = true } })
            // A Bot renamed on the gateway keeps its chat open under its new ID.
            .onChange(of: contacts.map(\.id)) {
                if let selection, currentID(selection) != selection { self.selection = currentID(selection) }
            }
            .tracksLooking(Binding(get: { looking.value }, set: lookingChanged))
            .onChange(of: selection, initial: true) { old, selected in
                if old != selected { FrameMark.untilFrame("chat.switch") }
                traceShown(old: old, selected)
                openChat.id = selected
                #if os(iOS)
                    // A profile pushed over the last chat mustn't open over the next.
                    showsProfile = false
                #endif
                select(looking.value ? selected : nil)
                if jump?.contactID != selected { jump = nil }
                if findingTask != nil || finding != nil, findingContact != selected { stopFinding() }
                // Leaving a chat stops what played in it.
                MediaPlayback.shared.stop(in: "window")
            }
            .onChange(of: query) { search.lookUp(query) }
            #if os(iOS)
                .onChange(of: search.status(query)) { _, status in
                    guard status != .searching else { return }
                    Trace.verbose("ui.search", "results=\(search.hits(query).count) chars=\(query.count)")
                }
            #endif
            .onChange(of: requested, initial: true) { _, requested in
                guard let requested else { return }
                selection = currentID(requested)
                openedRequested()
            }
            .onChange(of: requestedMessage, initial: true) { _, requested in
                guard let requested else { return }
                openedRequestedMessage()
                show(requested)
            }
            #if os(iOS)
                .alert(
                    "Can't Open the Link",
                    isPresented: Binding(get: { linkNotice != nil }, set: { if !$0 { dismissLinkNotice() } })
                ) {
                    Button("OK", role: .cancel) { dismissLinkNotice() }
                } message: {
                    Text(verbatim: linkNotice ?? "")
                }
            #else
                // Over the chat, long enough to read; Dismiss clears it sooner.
                .task(id: linkNotice) {
                    guard let linkNotice else { return }
                    AccessibilityNotification.Announcement(linkNotice).post()
                    try? await Task.sleep(for: .seconds(8))
                    // A newer notice restarted this wait.
                    guard !Task.isCancelled else { return }
                    dismissLinkNotice()
                }
            #endif
            // A closed window shows nothing, and it may not get a last scene phase.
            .onDisappear {
                select(nil)
                focused(false)
                MediaPlayback.shared.stop(in: "window")
            }
    }

    private var roomEditing: RoomEditing? {
        guard let renameRoom, let deleteRoom else { return nil }
        return RoomEditing(
            unavailable: roomsUnavailable, rename: renameRoom,
            delete: { contact in
                let gone = leave(contact)
                try await deleteRoom(contact)
                gone()
            }, saveSettings: saveRoomSettings, updateMembers: updateRoomMembers)
    }

    /// Diagnostics' word for what the window shows, and a line when the chat changes. Off, only
    /// the ID is kept, with nothing looked up or hashed.
    private func traceShown(old: Contact.ID?, _ selected: Contact.ID?) {
        guard Diagnostics.isRecording else {
            Diagnostics.showing(selected == nil ? "list" : "chat", chat: selected)
            return
        }
        let screen: String =
            switch contacts.first(where: { $0.id == selected })?.kind {
            case nil: "list"
            case .agent: "chat"
            case .room: "room"
            }
        Diagnostics.showing(screen, chat: selected)
        guard old != selected else { return }
        Trace.verbose(
            selected == nil ? "ui.chat_close" : "ui.chat_open",
            Trace.fields(
                selected.map { "chat=\(Trace.tag($0))" } ?? "", "kind=\(screen)",
                old.map { "from=\(Trace.tag($0))" } ?? ""))
    }

    /// Hiding or deleting the open Bot, or deleting the open room, closes its chat: on the Mac the
    /// chat below it in the sidebar opens, or the one above; on iPhone you're back at the list.
    /// Asked while it's still listed; what it returns runs once it's gone.
    private func leave(_ contact: Contact) -> () -> Void {
        #if os(macOS)
            let ids = shownChats.map(\.id)
        #else
            let ids: [Contact.ID] = []
        #endif
        let open = openChat
        guard let departure = ChatOrder.Departure(contact.id, open: open.id, in: ids) else { return {} }
        return { selection = departure.settle(open.id) }
    }

    private func lookingChanged(_ now: Bool) {
        guard now != looking.value else { return }
        looking.value = now
        select(now ? selection : nil)
        focused(now)
    }

    /// The list's selection, where picking the chat already open opens it again (`ChatPicking`).
    private var picking: Binding<Contact.ID?> {
        ChatPicking.binding($selection) { id in
            select(looking.value ? id : nil)
            if let contact = contacts.first(where: { $0.id == id }) { thread(contact)?.openedAgain() }
        }
    }

    @ViewBuilder private var content: some View {
        #if os(macOS)
            // The Mac lays the sidebar out itself: macOS 26's split view keeps its sidebar at 140 pt
            // or more and won't let an app set its width, so it can't become the 78 pt rail.
            HStack(spacing: 0) {
                sidebar(compact: showsRail)
                    .environment(\.chatShortcuts, commandHeld ? ChatOrder.numbered(shownChats.map(\.id)) : [:])
                    .frame(width: sidebarWidth)
                    .overlay(alignment: .trailing) { resizeEdge }
                    // Over the chat: as a side panel closes, the chat slides in from a little
                    // past the list's edge (`SlideClock`).
                    .zIndex(1)
                detailPane
                    .onPreferenceChange(TrayPopUpShown.self) { trayPopUpShown = $0 }
                    .zIndex(trayPopUpShown ? 2 : 0)
            }
            // The rail's card for the chat under the pointer, over the conversation.
            .railHoverCards()
            .animation(.smooth(duration: 0.25), value: showsRail)
            .onChange(of: showsRail) { _, rail in FrameMark.untilFrame(rail ? "sidebar.fold" : "sidebar.unfold") }
            // Search and New ride in the window's toolbar, beside the window buttons; the toolbar
            // also gives the title area its height. Anything drawn under it is hidden.
            .sidebarToolbar(
                leading: max(0, sidebarWidth - (showsToggleInToolbar ? Self.toolbarGroupWidth : Self.toolbarPairWidth)),
                search: searchButton, newRoom: newButton,
                toggle: showsToggleInToolbar
                    ? sidebarToggle.systemTip(showsRail ? "Expand Sidebar" : "Collapse Sidebar", shortcut: .sidebar)
                    : nil,
                shown: !showsRail
            )
            .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
            // Room for the open panel too: without it, a narrow window's panel pushes the sidebar
            // and the chat off its sides.
            .modifier(
                RoomForPanel(base: railWidth + zoomed(Self.chatMinWidth)) {
                    panelWidth.value = $0
                    measureRoom()
                }
            )
            .onGeometryChange(for: CGFloat.self) {
                $0.size.width
            } action: {
                windowWidth.value = $0
                measureRoom()
            }
            .onChange(of: [wantedWidth, zoomed(Self.chatMinWidth)]) { measureRoom() }
            .focusedSceneValue(\.windowCommands, windowCommands)
            .zoomKeys($zoomLevel, enabled: !showsPicture && !showsTable)
            .onChange(of: selection, initial: true) { _, selected in history.value.visit(selected) }
            .diagnosticsSheet("shortcuts", isOn: showsShortcuts)
            .sheet(isPresented: $showsShortcuts) { KeyboardShortcutsSheet() }
            .diagnosticsSheet("search", isOn: showsPalette)
            .diagnosticsSheet("picture", isOn: showsPicture)
            .diagnosticsSheet("table", isOn: showsTable)
            .tracksCommandHeld($commandHeld)
            .environment(\.messageBoxTakesTyping, !showsPalette && !showsPicture && !showsTable)
            .environment(\.viewerCoversWindow, showsPicture || showsTable)
            .coversTooltips(showsPalette)
            .overlay {
                if showsPalette {
                    CommandPalette(
                        contacts: contacts, members: members(of:),
                        canCreateRoom: createRoom != nil,
                        unreadOnly: $unreadOnly, markAllRead: markAllRead,
                        search: search, open: { picking.wrappedValue = $0 }, openMessage: show,
                        newRoom: { showsNewRoom = true }, newBot: botEditing.map { _ in { showsNewBot = true } },
                        settings: settings, close: { showsPalette = false })
                }
            }
        #else
            NavigationSplitView {
                sidebar(compact: false)
                    .navigationSplitViewColumnWidth(min: 260, ideal: 300, max: 380)
                    .searchable(text: $query)
                    // Shown nowhere on the list, but kept as the back button's label and VoiceOver's name.
                    .navigationTitle("Chats")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) { footer(false) }
                        // Always there, so the title never shows; `.toolbar(removing: .title)` would
                        // take this item away too. Brings its own glass, as the chat's name does.
                        ToolbarItem(placement: .principal) {
                            if let listLinkNote {
                                LinkPill(note: listLinkNote, action: settings)
                            } else {
                                Color.clear.frame(width: 1, height: 1).accessibilityHidden(true)
                            }
                        }
                        .sharedBackgroundVisibility(.hidden)
                        if library != nil {
                            ToolbarItem(placement: .topBarTrailing) { LibraryButton() }
                        }
                        ToolbarItem(placement: .topBarTrailing) { unreadMenu }
                        if routineGroups != nil {
                            ToolbarItem(placement: .topBarTrailing) {
                                // The bar item's own badge. With `inboxBadge`'s overlay the bar
                                // drew the clock but never ran the action, so Routines never opened.
                                Button("Routines", systemImage: "clock") { showsRoutines = true }
                                    .badge(inbox?.unreadCount ?? 0)
                                    // The bar reads the badge alone as "1 item": the name says
                                    // what the number means.
                                    .accessibilityLabel(Text(routinesSpoken(inbox?.unreadCount ?? 0)))
                            }
                        }
                        ToolbarItem(placement: .topBarTrailing) { newButton }
                    }
                    .diagnosticsSheet("routines", isOn: showsRoutines)
                    .sheet(isPresented: $showsRoutines) {
                        if let routineGroups {
                            RoutinesSheet(
                                groups: routineGroups(), inbox: inbox, refreshInbox: refreshInbox, library: library
                            ) {
                                showsRoutines = false
                            }
                        }
                    }
                    .onChange(of: requestedInbox.wrappedValue, initial: true) { _, asked in
                        guard asked else { return }
                        requestedInbox.wrappedValue = false
                        UserDefaults.standard.set(
                            AllRoutinesView.Mode.inbox.rawValue, forKey: AllRoutinesView.Mode.key)
                        showsRoutines = routineGroups != nil
                    }
                    .delayedLinkNote(linkStatus.note(), into: $listLinkNote)
                    .animation(.smooth(duration: 0.2), value: listLinkNote)
            } detail: {
                // A stack of its own, so a chat can push its agent's profile.
                NavigationStack { detailPane }
            }
        #endif
    }

    /// The list, or in the rail (`compact`) avatars only.
    private func sidebar(compact: Bool) -> some View {
        VStack(spacing: 0) {
            if contacts.isEmpty {
                ContentUnavailableView {
                    EmptyView()
                } description: {
                    Text(verbatim: emptyText)
                } actions: {
                    if let tryAgain {
                        Button("Try Again", action: tryAgain).buttonStyle(.clickable(.bordered))
                    }
                }
            } else {
                ContactList(
                    contacts: contacts, sections: sections, hiddenBots: hiddenBots, query: query, compact: compact,
                    selection: picking,
                    messages: search.hits(query), status: search.status(query), openMessage: show,
                    unreadOnly: $unreadOnly)
            }
        }
        #if os(macOS)
            // The list scrolls under the window buttons and the toolbar, on the chat header's glass,
            // and under the footer, which floats in glass like the chat's message box.
            .overlay(alignment: .top) { HeaderGlass(ground: Theme.window).frame(height: 0) }
            .safeAreaBar(edge: .bottom, spacing: 0) { sidebarFooter(compact: compact) }
            .scrollEdgeEffectStyle(.soft, for: [.top, .bottom])
            .background(Theme.window)
        #else
            .safeAreaInset(edge: .bottom) {
                if let update { UpdateBanner(update: update).padding(.horizontal, 16).padding(.bottom, 8) }
            }
        #endif
    }

    #if os(macOS)
        /// The footer (the connection and Needs You, each in its own glass); in the rail, Expand
        /// Sidebar above Needs You, in a circle of its own.
        private func sidebarFooter(compact: Bool) -> some View {
            // The rail's Expand glass draws into the gap and ignores a clip, so a strip of
            // the window colour covers that overflow. The wide footer keeps spacing 8.
            VStack(spacing: compact ? 0 : 8) {
                if compact, canLeaveRail {
                    FooterCircleButton(title: "Expand Sidebar", systemImage: "sidebar.left", action: toggleSidebar)
                        .tip("Expand Sidebar", shortcut: TipShortcut.sidebar.spoken())
                    // The glass draws past the 36 pt frame and fills the stack gap. A clear
                    // rim keeps the drawn 44 pt circle whole; a strip of the window colour
                    // then covers the overflow so the circles sit 8 pt apart
                    // (`SidebarFooter.railGlassRim`, `railFooterGap`). Drawn before Needs You,
                    // so the count capsule stays on top.
                    Color.clear
                        .frame(height: Theme.zoomed(SidebarFooter.railGlassRim, for: dynamicTypeSize))
                    Theme.window
                        .frame(height: Theme.zoomed(SidebarFooter.railFooterGap, for: dynamicTypeSize))
                        .allowsHitTesting(false)
                }
                if !compact, let update { UpdateBanner(update: update) }
                footer(compact)
            }
            // The list's 10 pt side inset, so the glass lines up with the rows' highlight and the
            // top bar; level with the message box at the bottom.
            .padding(.horizontal, compact ? 0 : 10)
            .padding(.bottom, ThreadPane.barEdgeMargin)
        }
    #endif

    #if os(macOS)
        /// The list narrows to the rail when you drag its edge in, or when the window leaves the
        /// chat too little room.
        private var sidebarWidth: CGFloat {
            dragWidth == nil && !windowRoom.fitsWanted ? railWidth : wantedWidth
        }

        private var wantedWidth: Double {
            dragWidth ?? (listWidth < Self.minListWidth ? railWidth : zoomed(listWidth))
        }

        private func measureRoom() {
            let width = windowWidth.value
            func fits(_ list: Double) -> Bool { width - list - panelWidth.value >= zoomed(Self.chatMinWidth) }
            let measured = WindowRoom(
                fitsWanted: width == 0 || fits(wantedWidth), fitsFullList: fits(zoomed(Self.fullWidth)))
            if measured != windowRoom { windowRoom = measured }
        }

        private var showsRail: Bool { sidebarWidth < zoomed(Self.minListWidth) }

        /// The window's zoom (View ▸ Zoom). The list's widths are stored at actual size and grow
        /// with it.
        private var zoom: Double { Double(Zoom.factor(dynamicTypeSize)) }
        private func zoomed(_ width: Double) -> Double { width * zoom }
        /// Never narrower than the window's buttons, which don't zoom.
        private var railWidth: Double { max(Self.railWidth, zoomed(Self.railWidth)) }

        private var searchButton: some View {
            Button("Search", systemImage: "magnifyingglass") { showsPalette = true }
                .systemTip("Search", shortcut: .search)
        }

        /// The menu bar's commands for this window (`UsualBotCommands`).
        private var windowCommands: WindowCommands {
            // One sheet at a time.
            let free = !showsNewBot && !showsNewRoom && !showsLibrary
            let canMakeRoom = createRoom != nil && agents.count >= NewRoomSheet.seats.lowerBound
            let shown = shownChats
            let ids = shown.map(\.id)
            var commands = WindowCommands(search: { showsPalette.toggle() })
            commands.unreadOnly = $unreadOnly
            commands.markAllRead = markAllRead
            commands.showShortcuts = { showsShortcuts = true }
            let all = Set(contacts.map(\.id))
            var visited = history.value
            visited.visit(selection)
            if visited.canGoBack(among: all) {
                commands.back = { [history] in selection = history.value.goBack(among: all) ?? selection }
            }
            if visited.canGoForward(among: all) {
                commands.forward = { [history] in selection = history.value.goForward(among: all) ?? selection }
            }
            if botEditing != nil, free {
                commands.newBot = {
                    showsPalette = false
                    showsNewBot = true
                }
            }
            if canMakeRoom, free {
                commands.newRoom = {
                    showsPalette = false
                    showsNewRoom = true
                }
            }
            if library != nil, free {
                commands.library = {
                    showsPalette = false
                    showsLibrary = true
                }
            }
            if !showsRail || canLeaveRail {
                commands.sidebar = (showsRail ? "Expand Sidebar" : "Collapse Sidebar", toggleSidebar)
            }
            if !ids.isEmpty {
                commands.previousChat = { selection = ChatOrder.step(from: selection, by: -1, in: ids) }
                commands.nextChat = { selection = ChatOrder.step(from: selection, by: 1, in: ids) }
            }
            let numbers = ChatOrder.numbered(ids)
            commands.numberedChats = shown.filter { numbers[$0.id] != nil }.map { chat in
                (chat.name, { picking.wrappedValue = chat.id })
            }
            if let pausing = botPausing, pausing.unavailable == nil, pausing.pauses.busy.isEmpty {
                if !pausing.everyBotPaused() { commands.pauseAll = { pausing.all(resuming: false) } }
                let paused = pausing.pausedCount()
                if paused > 0 { commands.resumeAll = (paused, { pausing.all(resuming: true) }) }
            }
            return commands
        }

        /// The sidebar's chats in order, without those in folded sections or snoozed, and with the
        /// Unread filter on, only those it keeps. The rail folds nothing.
        private var shownChats: [Contact] {
            let listed = unreadOnly ? contacts.filter { UnreadFilter.shows($0, selection: selection) } : contacts
            let blocks = SidebarBlock.blocks(
                for: listed, in: sections?.sections ?? [], pinOrder: sections?.pinOrder ?? [])
            let folds = !showsRail && sections?.sections.isEmpty == false
            return ChatOrder.shown(blocks) { folds && sections?.isFolded($0) == true }
        }

        private func toggleSidebar() {
            withAnimation(.smooth(duration: 0.25)) { listWidth = showsRail ? Self.fullWidth : Self.railWidth }
        }

        private var sidebarToggle: some View {
            Button(
                showsRail ? "Expand Sidebar" : "Collapse Sidebar", systemImage: "sidebar.left",
                action: toggleSidebar
            )
        }

        /// A window too narrow for the list keeps the rail, so a button there would do nothing.
        private var canLeaveRail: Bool { windowRoom.fitsFullList }

        /// The toolbar's row doesn't fit it in the narrowest list.
        private var showsToggleInToolbar: Bool { sidebarWidth >= Self.toolbarGroupWidth }

        /// What the window buttons and the toolbar's glass group take from the list's width, with
        /// and without the sidebar toggle. Measured from screenshots.
        private static var toolbarGroupWidth: Double { 229 }
        private static var toolbarPairWidth: Double { 197 }

        /// The sidebar's edge: drag it to resize. Let go narrower than a list fits and it settles
        /// on the rail; pull the rail out far enough and it opens to the full list.
        private var resizeEdge: some View {
            Rectangle()
                .fill(Color.primary.opacity(0.001))
                // Inside the list's edge: the list is drawn over the chat (for a side panel's
                // slide), and the chat keeps its clicks. No wider: the list's scroll knob sits
                // a few points in from that edge.
                .zoomedFrame(width: 4)
                .pointerStyle(.frameResize(position: .trailing))
                .gesture(
                    DragGesture(minimumDistance: 1, coordinateSpace: .global)
                        .onChanged { drag in
                            let start = dragStart ?? Double(sidebarWidth)
                            dragStart = start
                            dragWidth = min(max(start + drag.translation.width, railWidth), zoomed(Self.maxWidth))
                        }
                        .onEnded { _ in
                            let released = dragWidth ?? sidebarWidth
                            let target: Double
                            if released < zoomed(Self.minListWidth) {
                                // Out of the rail opens the list; in from the list closes to the rail.
                                let fromRail = (dragStart ?? released) < zoomed(Self.minListWidth)
                                target = fromRail && released > railWidth + 30 ? Self.fullWidth : Self.railWidth
                            } else {
                                target = released / zoom
                            }
                            withAnimation(.smooth(duration: 0.25)) {
                                listWidth = target
                                dragWidth = nil
                            }
                            dragStart = nil
                        }
                )
                .accessibilityHidden(true)
        }

        /// The rail: the window's three buttons with their margins, and room around its avatars.
        private static var railWidth: Double { SidebarFooter.railWidth }
        /// Narrower than this, the list's names and previews don't fit.
        private static var minListWidth: Double { 220 }
        private static var fullWidth: Double { 280 }
        private static var maxWidth: Double { 380 }
        /// The chat keeps at least this much; a narrower window folds the list to the rail.
        private static var chatMinWidth: Double { 360 }
    #endif

    /// The chat, with word of a message search or a link is loading it for.
    private var detailPane: some View {
        let shown = contacts.first { $0.id == selection }
        #if os(macOS)
            let notice = finding ?? linkNotice.map(FindingNotice.State.unavailable)
        #else
            // iPhone may be at the list, where the chat's column isn't: its alert says it instead.
            let notice = finding
        #endif
        return detail.findingNotice(notice, dismiss: dismissNotice)
            #if os(macOS)
                // Help › Mark a Slow Moment's word that it's noted, where the finding notice shows.
                .diagnosticsNote(markedMoments)
                // File ▸ Open in New Window and Copy Link to Chat.
                .chatLinkCommand(shown?.id, linking: chatLinking)
                // The open chat's Notifications in the menu bar's View menu.
                .focusedSceneValue(
                    \.chatAlerts,
                    shown.flatMap { contact in
                        pushSettings.map { ChatAlertsCommand(contact: contact, push: $0, isOnline: isOnline) }
                    })
            #endif
    }

    private func dismissNotice() {
        stopFinding()
        dismissLinkNotice()
    }

    @ViewBuilder private var detail: some View {
        if let contact = contacts.first(where: { $0.id == selection }), let room = room(contact) {
            RoomPane(
                contact: contact, members: members(of: contact), room: room,
                agents: Dictionary(
                    (contacts + hiddenBots).filter { $0.kind == .agent }.map { ($0.id, $0) },
                    uniquingKeysWith: { first, _ in first }),
                hidden: Set(hiddenBots.map(\.id)),
                skills: skills, planLimits: planLimits, jump: jump(in: contact), jumped: { jump = nil },
                requestedFile: requestedFile, openedRequestedFile: openedRequestedFile)
        } else if let contact = contacts.first(where: { $0.id == selection }) {
            #if os(macOS)
                ProfileSide(profile: { profile(contact, $0) }) { showsProfile, toggle in
                    chat(contact, toggleProfile: toggle, showsProfile: showsProfile)
                }
            #else
                let panel = profile(contact) { showsProfile = false }
                chat(contact, toggleProfile: panel.map { _ in { showsProfile.toggle() } }, showsProfile: $showsProfile)
                    // Pushed from the chat, as in Grok's phone app. Not an inspector: its content
                    // sits in the chat's navigation stack, so its toolbar joins the chat's bar.
                    .navigationDestination(
                        isPresented: Binding(get: { showsProfile && panel != nil }, set: { showsProfile = $0 })
                    ) {
                        panel
                    }
            #endif
        } else {
            ContentUnavailableView(
                "No chat selected", systemImage: "bubble.left.and.bubble.right",
                description: Text("Pick one from the list.")
            )
            .paneChrome()
        }
    }

    /// A Bot's chat, and the file it has open beside it.
    private func chat(_ contact: Contact, toggleProfile: (() -> Void)?, showsProfile: Binding<Bool>) -> some View {
        ThreadPane(
            contact: contact, members: members(of: contact), thread: thread(contact),
            open: { open(contact) }, toggleProfile: toggleProfile,
            jump: jump(in: contact), jumped: { jump = nil },
            kept: { id in
                contacts.first { $0.id == id && $0.kind == .agent }.flatMap { kept in
                    thread(kept).map { KeptChat(contact: kept, thread: $0) }
                }
            }
        )
        .fileViewer(
            in: contact.id, otherPanel: showsProfile, requested: requestedFile,
            openedRequested: openedRequestedFile
        )
    }

    private func show(_ hit: MessageHit) {
        stopFinding()
        if let itemID = hit.itemID {
            jump = MessageJump(contactID: hit.contactID, itemID: itemID)
            selection = hit.contactID
            return
        }
        // Found by the gateway in history this device hasn't loaded: open the chat, load it, then jump.
        selection = hit.contactID
        findingContact = hit.contactID
        finding = .finding
        findingTask = Task {
            let location = await search.locate(hit)
            guard !Task.isCancelled else { return }
            findingTask = nil
            switch location {
            case .item(let itemID):
                finding = nil
                jump = MessageJump(contactID: hit.contactID, itemID: itemID)
            case .unavailable(let reason):
                finding = .unavailable(reason)
                AccessibilityNotification.Announcement(reason).post()
                // Long enough to read; Dismiss or another chat clears it sooner.
                try? await Task.sleep(for: .seconds(8))
                if finding == .unavailable(reason) { finding = nil }
            }
        }
    }

    /// The Library's Show in Chat: closes it and opens the chat at the item's message, as search does.
    private func showInChat(_ item: LibraryItem) {
        showsLibrary = false
        stopFinding()
        jump = MessageJump(contactID: item.contactID, itemID: item.itemID)
        selection = item.contactID
    }

    /// A copied link's message: its chat opens and shows it, as a search result does, or says
    /// it's no longer there.
    private func show(_ request: MessageRequest) {
        stopFinding()
        selection = request.chat
        // Most links find their message in what's loaded, without a word over the chat.
        if let itemID = search.loadedLinked(request) {
            jump = MessageJump(contactID: request.chat, itemID: itemID)
            return
        }
        findingContact = request.chat
        finding = .finding
        findingTask = Task {
            let location = await search.locateLinked(request)
            guard !Task.isCancelled else { return }
            findingTask = nil
            switch location {
            case .item(let itemID):
                finding = nil
                jump = MessageJump(contactID: request.chat, itemID: itemID)
            case .unavailable(let reason):
                finding = .unavailable(reason)
                AccessibilityNotification.Announcement(reason).post()
                try? await Task.sleep(for: .seconds(8))
                if finding == .unavailable(reason) { finding = nil }
            }
        }
    }

    private func stopFinding() {
        findingTask?.cancel()
        findingTask = nil
        finding = nil
        findingContact = nil
    }

    private func jump(in contact: Contact) -> MessageJump? {
        jump?.contactID == contact.id ? jump : nil
    }

    private var agents: [Contact] {
        contacts.filter { $0.kind == .agent }.sorted(by: Contact.rosterOrder)
    }

    /// The +: New Bot and New Room, or just New Room where Bots can't be made.
    /// Mark All as Read, while anything is unread.
    private var markAllRead: (() -> Void)? {
        guard let readMarking, contacts.contains(where: \.hasUnread) else { return nil }
        return readMarking.markAllRead
    }

    #if os(iOS)
        /// The Unread filter and Mark All as Read, beside New. Filled while the filter is on.
        private var unreadMenu: some View {
            Menu {
                Toggle(
                    "Unread Only", systemImage: "envelope.badge",
                    isOn: $unreadOnly.animation(.smooth(duration: 0.2)))
                Button("Mark All as Read", systemImage: "envelope.open") { markAllRead?() }
                    .disabled(markAllRead == nil)
                if let botPausing {
                    Divider()
                    botPausing.allItems
                }
            } label: {
                Label(
                    "Filter",
                    systemImage: unreadOnly
                        ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
            }
            .accessibilityLabel(Text("Filter"))
            .accessibilityValue(unreadOnly ? Text("Unread only") : Text("All chats"))
        }
    #endif

    @ViewBuilder private var newButton: some View {
        if botEditing != nil {
            Menu {
                Button("New Bot", systemImage: "person.crop.circle.badge.plus") { showsNewBot = true }
                if createRoom != nil {
                    Button("New Room", systemImage: "person.2") { showsNewRoom = true }
                }
            } label: {
                Label("New", systemImage: "plus")
            }
            .menuIndicator(.hidden)
            .clickable()
            .systemTip("New Bot or Room")
        } else if createRoom != nil {
            Button {
                showsNewRoom = true
            } label: {
                Label("New Room", systemImage: "plus")
            }
            .systemTip("New Room", shortcut: .newRoom)
        }
    }

    private func members(of contact: Contact) -> [Contact] {
        let byID = Dictionary((contacts + hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return ContactList.members(of: contact, in: byID)
    }
}

#if os(macOS)
    extension View {
        /// Search and New at the list's right edge, level with the window buttons, in the toolbar's
        /// own glass. A clear item as wide as the list leaves pushes them there; it has no glass of
        /// its own. In the rail only that item stays, empty, keeping the title area's height.
        fileprivate func sidebarToolbar(
            leading: CGFloat, search: some View, newRoom: some View, toggle: (some View)?, shown: Bool
        ) -> some View {
            toolbar {
                ToolbarItem(placement: .navigation) {
                    Color.clear.frame(width: shown ? leading : 0, height: 1).accessibilityHidden(true)
                }
                .sharedBackgroundVisibility(.hidden)
                if shown {
                    ToolbarItemGroup(placement: .navigation) {
                        if let toggle { toggle }
                        search
                        newRoom
                    }
                }
            }
        }
    }
#endif

/// The chat list's Routines button as VoiceOver names it: "Routines, 1 needs you".
func routinesSpoken(_ count: Int) -> String {
    switch count {
    case 1: String(localized: "Routines, 1 needs you")
    case 2...: String(localized: "Routines, \(count) need you")
    default: String(localized: "Routines")
    }
}

#if os(macOS)
    /// A box, so writing it doesn't update the view.
    private final class WindowWidth {
        var value: CGFloat = 0
    }

    /// Whether the window leaves the chat its least width beside the list you chose, and beside the
    /// full list.
    private struct WindowRoom: Equatable {
        var fitsWanted = true
        var fitsFullList = false
    }
#endif
