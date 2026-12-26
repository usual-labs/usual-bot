import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// The agent's card beside the chat: who it is, this chat's model, thinking and context, a row for
/// each of its pages (routines, skills, apps, vault, what it may do without asking, the machine it
/// runs on) and its next routines.
/// A trailing column on the Mac, where a row opens its page in place with a glass back button; on
/// iPhone a list whose rows push each page, as in Settings.
struct ProfilePanel: View {
    enum Tab: Hashable, CaseIterable {
        case routines, skills, apps, vault, allowed, phone, machine

        var title: LocalizedStringKey {
            switch self {
            case .routines: "Routines"
            case .skills: "Skills"
            case .apps: "Apps"
            case .vault: "Vault"
            case .allowed: "Allowed"
            case .phone: "Phone"
            case .machine: "Machine"
            }
        }
    }

    let contact: Contact
    let routines: RoutineList
    let skills: SkillList
    let apps: MCPServerList
    /// The apps it connects through the Nous Portal, shown on the Apps page.
    var connectors: ConnectorList? = nil
    let vault: VaultList
    /// Its Always-allow rules.
    let allowed: AlwaysAllowList
    /// What it may use on this iPhone; its row shows only where there's a phone to answer with.
    var phone: PhoneAccess? = nil
    /// Ask Hermes, for the Phone page on a gateway without Hermes Mobile.
    var askHermes: (String) -> Void = { _ in }
    let gateway: GatewayAddress
    let link: AppModel.Link
    let gatewayDetails: GatewayDetails?
    let loadGatewayDetails: () async -> Void
    /// The agent's chat, whose model, thinking and context the profile shows.
    var thread: ChatThread? = nil
    /// A routine sheet's picture viewer. `nil` where there's no Library.
    let library: LibraryReading?
    let close: () -> Void

    /// The Mac panel's open page; none shows the Bot's overview.
    @State private var page: Tab?
    /// A routine (or New Routine) open in the Mac panel in place of the Routines page.
    @State private var routinePage: RoutineSheet?
    @State private var botEdit: BotEdit?
    @State private var isDropTarget = false
    @State private var showsWholeDescription = false
    @State private var showsBarTitle = false
    @Environment(\.botEditing) private var botEditing
    /// Where the Machine page finds the Bot's computer.
    @Environment(\.screens) private var screens
    #if os(macOS)
        /// Closed, the Mac's panel stays built (`sidePanel`'s `keepsBuilt`).
        @Environment(\.sidePanelShown) private var shown
        /// The chat beside it, for its call, Find and export.
        @Environment(\.chatControls) private var controls
    #endif

    /// The Mac panel's width until you drag it, and the narrowest it goes.
    static let width: CGFloat = 390

    var body: some View {
        #if os(macOS)
            Group {
                if let page {
                    self.page(page, top: AnyView(pageTitle(page)))
                } else {
                    ProfileForm(top: nil) { overview }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(.smooth(duration: 0.2), value: thread?.runningProcesses.isEmpty)
            .overlay(alignment: .topLeading) { backButton }
            .overlay(alignment: .topTrailing) { moreMenu }
            .onExitCommand(perform: page == nil ? nil : { goBack() })
            .onChange(of: contact.id) {
                page = nil
                routinePage = nil
            }
            .onChange(of: page) { routinePage = nil }
            // Closed, it's inert and opens again at the overview; a page polling its Bot stops.
            .onChange(of: shown) { if !shown { page = nil } }
            .botEditor($botEdit)
            // Each time it opens: a panel kept built while closed reads them again too.
            .task(id: "\(contact.id) \(isOnline) \(shown)") {
                guard shown else { return }
                // After the panel's slide: started with it, the reads' updates held up its frames.
                try? await Task.sleep(for: .seconds(SidePanelMotion.duration))
                guard !Task.isCancelled else { return }
                await loadCounts()
            }
        #else
            // Pushed from the chat and laid out like a contact's info page: the Bot centred at the
            // top, then Settings rows. Its name moves into the bar once the top scrolls away.
            List { overview }
                .listStyle(.insetGrouped)
                .animation(.smooth(duration: 0.2), value: thread?.runningProcesses.isEmpty)
                // Next Up's switches: the app's ink tint draws them white in dark mode.
                .toggleStyle(.systemSwitch)
                .navigationTitle(contact.name)
                .navigationBarTitleDisplayMode(.inline)
                .onScrollGeometryChange(for: Bool.self) { geometry in
                    geometry.contentOffset.y + geometry.contentInsets.top > Self.nameScrollsAway
                } action: { _, isAway in
                    withAnimation(.easeOut(duration: 0.2)) { showsBarTitle = isAway }
                }
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        Text(contact.name)
                            .font(.headline)
                            .lineLimit(1)
                            .opacity(showsBarTitle ? 1 : 0)
                            .accessibilityHidden(!showsBarTitle)
                    }
                    if let botEditing {
                        ToolbarItem(placement: .topBarTrailing) {
                            Menu {
                                BotMenuItems(
                                    contact: contact, editing: botEditing, edit: $botEdit, includesRemoval: false)
                            } label: {
                                Label("Edit Bot", systemImage: "ellipsis")
                            }
                        }
                    }
                }
                .botEditor($botEdit)
                .task(id: "\(contact.id) \(isOnline)") { await loadCounts() }
        #endif
    }

    #if os(iOS)
        /// About where the centred name passes under the bar.
        private static let nameScrollsAway: CGFloat = 150

        /// Hide and Delete at the end, as a contact's page puts its destructive actions.
        @ViewBuilder private var removal: some View {
            if let botEditing {
                Section {
                    Button("Hide Bot") { botEdit = .hide(contact) }
                    if botEditing.canDelete(contact) {
                        Button("Delete Bot", role: .destructive) { botEdit = .delete(contact) }
                    }
                } footer: {
                    if let reason = botEditing.unavailable {
                        Text(reason)
                    } else {
                        Text("A hidden Bot keeps working and comes back from Settings › General.")
                    }
                }
                .disabled(botEditing.unavailable != nil)
            }
        }
    #endif

    /// The Bot, this chat's settings, the rows for its pages and its next routines.
    @ViewBuilder private var overview: some View {
        Section {
        } header: {
            #if os(macOS)
                VStack(alignment: .leading, spacing: 16) {
                    header
                    if let controls {
                        ChatActions(contact: contact, thread: thread, controls: controls, look: .buttons)
                            // As wide as the form's cards, which reach past its headers.
                            .padding(.horizontal, -10)
                    }
                }
                .textCase(nil)
                // As the pages' titles, under the panel's round buttons.
                .padding(.top, 8)
                .padding(.bottom, 14)
            #else
                header
                    .textCase(nil)
                    .padding(.bottom, -8)
            #endif
        }
        if let thread { RunningSection(thread: thread) }
        #if os(iOS)
            if let description = contact.details?.description {
                Section { ProfileAbout(description: description) }
            }
            if let thread {
                PhoneChatSection(thread: thread, agentName: contact.name, agentDefault: contact.details)
            }
        #else
            if let thread {
                ChatModelSection(thread: thread, agentName: contact.name, agentDefault: contact.details)
            }
        #endif
        PauseSection(contact: contact)
        ChatAlertsSection(contact: contact)
        ProfileRows(
            contact: contact, routines: routines, skills: skills, apps: apps, vault: vault, allowed: allowed,
            phone: phone, open: { page = $0 }
        ) { tab in
            page(tab)
                #if os(iOS)
                    .navigationTitle(tab.title)
                    .navigationBarTitleDisplayMode(.inline)
                #endif
        }
        NextRoutines(routines: routines) { page = .routines }
        BackUpSection(contact: contact)
        #if os(iOS)
            removal
        #endif
    }

    /// The rows' counts; each page reloads its own when opened. Again once the link is up: the
    /// vault's goes over it, and a panel shown at launch or while reconnecting comes before it.
    private func loadCounts() async {
        async let routinesLoad: Void = routines.refresh()
        async let skillsLoad: Void = skills.refresh()
        async let appsLoad: Void = apps.refresh()
        async let allowedLoad: Void = allowed.refresh()
        _ = await (routinesLoad, skillsLoad, appsLoad, allowedLoad)
        // For Back Up, which shows only once the gateway says it can.
        await botEditing?.checkBackups()
        if isOnline { await vault.refresh() }
    }

    @ViewBuilder private func page(_ tab: Tab, top: AnyView? = nil) -> some View {
        switch tab {
        case .routines:
            #if os(macOS)
                RoutinesView(list: routines, agentName: contact.name, library: library, top: top, inPlace: $routinePage)
            #else
                RoutinesView(list: routines, agentName: contact.name, library: library, top: top)
            #endif
        case .skills:
            SkillsView(list: skills, agentName: contact.name, top: top)
        case .apps:
            AppsView(list: apps, connectors: connectors, agentName: contact.name, top: top)
                .id(apps.profile)
        case .vault:
            // Per Bot, so nothing typed for one agent can carry over to the next.
            VaultView(list: vault, agentName: contact.name, isOnline: isOnline, top: top)
                .id(vault.profile)
        case .allowed:
            AllowedView(list: allowed, thread: thread, agentName: contact.name, top: top)
                .id(allowed.profile)
        case .phone:
            if let phone {
                PhoneAccessPage(
                    phone: phone, profile: contact.details?.profile ?? contact.id, agentName: contact.name,
                    isOnline: isOnline, askHermes: askHermes, top: top)
            }
        case .machine:
            MachineView(
                details: contact.details, gateway: gateway, link: link, gatewayDetails: gatewayDetails,
                skillsOn: skills.phase == .ready ? skills.skills.filter(\.enabled).count : nil,
                load: loadGatewayDetails, computer: screens.map { (contact: contact, screen: $0.screen(for: contact)) },
                top: top)
        }
    }

    private var isOnline: Bool {
        if case .online = link { return true }
        return false
    }

    #if os(macOS)
        /// Back to the overview from a page, level with the close button. Esc and ⌘[ do the same.
        @ViewBuilder private var backButton: some View {
            if page != nil {
                let titleText =
                    routinePage != nil
                    ? String(localized: "Back to Routines") : String(localized: "Back to \(contact.name)")
                let title = Text(verbatim: titleText)
                Button(action: goBack) {
                    SidePanelIcon(systemName: "chevron.left")
                }
                .buttonStyle(.clickable)
                .keyboardShortcut("[", modifiers: .command)
                .tip("Back", shortcut: TipShortcut("["), hint: false)
                .accessibilityLabel(title)
                .padding(.top, 9)
                .padding(.leading, 8)
                .ignoresSafeArea(.container, edges: .top)
            }
        }

        /// From a routine to the Routines page, and from a page to the Bot.
        private func goBack() {
            if routinePage != nil { routinePage = nil } else { page = nil }
        }

        /// A page's title and whose it is, at the top of its form, under the panel's round buttons.
        private func pageTitle(_ tab: Tab) -> some View {
            Section {
            } header: {
                HStack(spacing: 10) {
                    AgentAvatar(contact: contactWithoutActivity, size: 32)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(tab.title)
                            .scaledFont(size: 17, weight: .semibold)
                            .foregroundStyle(Theme.ink)
                            .accessibilityAddTraits(.isHeader)
                        Text(contact.name)
                            .zoomedFont(.subheadline)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    Spacer(minLength: 0)
                }
                .textCase(nil)
                .padding(.top, 8)
                .padding(.bottom, 6)
            }
        }

        /// The chat's link, window and export, then the Bot's name, picture and deletion, beside the
        /// panel's close button.
        @ViewBuilder private var moreMenu: some View {
            if controls != nil || botEditing != nil {
                SidePanelMenu {
                    if let controls {
                        ChatCopyItems(contact: contact, thread: thread, controls: controls)
                        Divider()
                    }
                    if let botEditing {
                        BotMenuItems(contact: contact, editing: botEditing, edit: $botEdit)
                    }
                }
            }
        }
    #endif

    /// The Bot's picture, its name and what it's doing: centred on iPhone, with the description in
    /// its own card below; beside each other in the Mac panel, with the description under them.
    @ViewBuilder private var header: some View {
        #if os(iOS)
            VStack(spacing: 4) {
                avatar(size: 96)
                    .padding(.bottom, 8)
                Text(contact.name)
                    .scaledFont(size: 26, weight: .bold)
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                statusLine
            }
            .frame(maxWidth: .infinity)
        #else
            macHeader
        #endif
    }

    private func avatar(size: CGFloat) -> some View {
        AgentAvatar(contact: contactWithoutActivity, size: size)
            .overlay {
                if isDropTarget {
                    Circle().strokeBorder(
                        Theme.ink.opacity(0.4), style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
                }
            }
            .botPictureDrop(isTargeted: $isDropTarget, enabled: botEditing?.unavailable == nil) { data in
                botEdit = .usePicture(contact, data)
            }
    }

    private var statusLine: some View {
        HStack(spacing: 5) {
            Circle().fill(dotColor).frame(width: 7, height: 7)
            Text(status)
        }
        .zoomedFont(.subheadline)
        .foregroundStyle(Theme.secondaryInk)
        .accessibilityElement(children: .combine)
    }

    /// The Bot's picture beside its name and what it's doing, then its description, cut to three
    /// lines until More.
    private var macHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                avatar(size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text(contact.name)
                        .scaledFont(size: 20, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(2)
                        .accessibilityAddTraits(.isHeader)
                    statusLine
                }
                Spacer(minLength: 0)
            }
            if let description = contact.details?.description {
                VStack(alignment: .leading, spacing: 2) {
                    Text(description)
                        .scaledFont(size: 13.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(showsWholeDescription ? nil : 3)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                    if description.count > Self.longDescription {
                        Button(showsWholeDescription ? "Less" : "More") { showsWholeDescription.toggle() }
                            .buttonStyle(.clickable(.borderless))
                            .zoomedFont(.subheadline)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// About where three lines run out at the panel's narrowest.
    private static let longDescription = 140

    /// What the Bot is doing, or why it can't be reached.
    /// The sidebar badge's colour for a Bot that needs you; otherwise the connection's.
    private var dotColor: Color {
        guard isOnline else { return Theme.secondaryInk }
        return contact.activity == .needsYou ? Theme.needsYouInk : Theme.online
    }

    private var status: String {
        switch link {
        case .connecting: return String(localized: "Connecting…")
        case .offline: return String(localized: "Offline")
        case .online: return contact.activity == .idle ? String(localized: "Online") : contact.activity.label
        }
    }

    /// The panel's avatar never pulses.
    private var contactWithoutActivity: Contact {
        var copy = contact
        copy.activity = .idle
        return copy
    }
}

/// A profile page: a grouped form whose switches keep the app's legible grey, under what the Mac
/// panel puts at the top of every page (its title and whose it is).
struct ProfileForm<Content: View>: View {
    let top: AnyView?
    @ViewBuilder let content: () -> Content

    var body: some View {
        Form {
            if let top { top }
            content()
        }
        .formStyle(.grouped)
        .thinScroller()
        .toggleStyle(.systemSwitch)
    }
}

/// A section's title in the profile panel, every section's, with the page's main action at the
/// trailing end (New Routine, New App) as a bare icon: give it a `.help` naming it. Styled here:
/// the grouped form drew some plain titles small and grey and others large and bold.
struct ProfileSectionHeader<Action: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let action: () -> Action

    init(_ title: LocalizedStringKey, @ViewBuilder action: @escaping () -> Action) {
        self.title = title
        self.action = action
    }

    var body: some View {
        HStack {
            Text(title)
                .zoomedFont(.subheadline)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            // A ghost button, the developer's choice over a filled one. A system style, which a
            // menu (New Item) takes too.
            action()
                .labelStyle(.iconOnly)
                .buttonStyle(.borderless)
                .menuStyle(.button)
                .menuIndicator(.hidden)
                .zoomedFont(size: 13, weight: .medium)
                .foregroundStyle(Theme.secondaryInk)
                .textCase(nil)
                .clickable()
                .fixedSize()
        }
    }
}

extension ProfileSectionHeader where Action == EmptyView {
    init(_ title: LocalizedStringKey) {
        self.init(title) { EmptyView() }
    }
}

/// A page's list while it loads.
struct ProfileLoading: View {
    var body: some View {
        ProgressView().controlSize(.small).frame(maxWidth: .infinity)
    }
}

/// Why a page's list didn't load, and Try Again.
struct ProfileFailure: View {
    let message: String
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(message).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Button("Try Again") { Task { await retry() } }.buttonStyle(.clickable(.bordered))
        }
    }
}
