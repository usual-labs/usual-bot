import HermesKit
import SwiftUI

/// The sidebar: the pinned chats as tiles in the order you put them, then every other agent and
/// room by its newest message, grouped into sections once there are any, and last the snoozed
/// chats, folded. A search lists its matches together, snoozed ones too, then on iPhone the
/// messages that match, and the rail groups without tiles or headings and leaves snoozed chats out.
/// The Unread filter keeps chats with something unread or waiting on you, and a pill floats over
/// the list while unread chats are scrolled out of sight.
struct ContactList: View {
    let contacts: [Contact]
    /// How the list is grouped; `nil` lists everything together.
    var sections: SidebarSections?
    /// Not listed, but still drawn in their rooms' pictures.
    var hiddenBots: [Contact] = []
    /// Shows only contacts whose name or last message contains it.
    var query = ""
    /// The narrow window's rail: avatars only.
    var compact = false
    @Binding var selection: Contact.ID?
    /// Messages that match `query`, shown under the chats (iPhone; the Mac searches in its palette).
    var messages: [MessageHit] = []
    /// Whether the gateway is still searching older messages, or can't be asked.
    var status: MessageSearchStatus = .idle
    var openMessage: (MessageHit) -> Void = { _ in }
    /// Unread chats only (`UnreadFilter`), which the list can turn off.
    var unreadOnly: Binding<Bool> = .constant(false)

    /// The section whose name is being edited in its heading.
    @State private var renaming: ContactSection.ID?
    @State private var deleting: ContactSection?
    /// Where the chat being dragged would land.
    @State private var dropTarget: SidebarDropTarget?
    @State private var roomEdit: RoomEdit?
    @State private var botEdit: BotEdit?
    /// Rows at least partly on screen, for the unread pill.
    @State var visibleRows: Set<Contact.ID> = []
    /// A chat swiped to snooze on iPhone, until a length is chosen.
    @State private var snoozing: Contact?
    /// The Snoozed list starts folded.
    @State var showsSnoozed = false
    #if os(macOS)
        @State private var scrollPosition = ScrollPosition()
        @State private var dragGeometry = SidebarDragGeometry()
    #endif
    @Environment(\.roomEditing) private var roomEditing
    @Environment(\.botEditing) private var botEditing
    @Environment(\.readMarking) private var readMarking
    @Environment(\.chatSnoozing) private var chatSnoozing
    @Environment(\.botPausing) private var botPausing
    @Environment(\.chatLinking) private var chatLinking
    /// "Waiting on you" above the chats, while anything is (`WaitingSheet`).
    @Environment(\.waitingEntry) private var waitingEntry
    /// A crash report waiting to be offered, above Waiting on you.
    @State private var crashOffer = CrashReportOffer()

    var body: some View {
        let byID = Dictionary((contacts + hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let filtering = isFiltering
        let matching = contacts.filter {
            Self.matches($0, query) && (!filtering || UnreadFilter.shows($0, selection: selection))
        }
        Group {
            if filtering, matching.isEmpty {
                ContentUnavailableView {
                    Label("No Unread Chats", systemImage: "checkmark.circle")
                } actions: {
                    Button("Show All Chats") { unreadOnly.wrappedValue = false }
                        .buttonStyle(.clickable(.bordered))
                }
            } else if matching.isEmpty, messages.isEmpty, status != .searching, !contacts.isEmpty {
                ContentUnavailableView {
                    Label("Nothing matches “\(term)”", systemImage: "magnifyingglass")
                }
            } else {
                list(blocks(of: matching), snoozed: snoozed(in: matching), byID: byID)
            }
        }
        .snoozeDialog($snoozing, snoozing: chatSnoozing)
        .roomEditor($roomEdit)
        .botEditor($botEdit)
        .confirmationDialog(
            "Delete “\(deleting?.name ?? "")”?",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible, presenting: deleting
        ) { section in
            Button("Delete", role: .destructive) { sections?.delete(section, contacts: contacts) }
        } message: { _ in
            Text("Its chats move to Other.")
        }
        .alert(
            "Couldn't save that change",
            isPresented: Binding(
                get: { sections?.problem != nil }, set: { if !$0 { sections?.problem = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(sections?.problem ?? "")
        }
    }

    static func matches(_ contact: Contact, _ query: String) -> Bool {
        let query = query.trimmingCharacters(in: .whitespaces)
        guard !query.isEmpty else { return true }
        return contact.name.localizedCaseInsensitiveContains(query)
            || contact.preview?.localizedCaseInsensitiveContains(query) == true
    }

    var isSearching: Bool {
        !term.isEmpty
    }

    private var term: String { query.trimmingCharacters(in: .whitespaces) }

    /// Hidden while nothing waits, and during a search.
    private var shownWaiting: WaitingEntry? {
        guard let waitingEntry, waitingEntry.count > 0, !isSearching else { return nil }
        return waitingEntry
    }

    private var searchesMessages: Bool {
        #if os(iOS)
            MessageSearch(query) != nil
        #else
            false
        #endif
    }

    /// Whether sections shape the list right now.
    private var isGrouped: Bool {
        sections?.sections.isEmpty == false && !isSearching
    }

    private var showsHeadings: Bool {
        isGrouped && !compact
    }

    private func blocks(of matching: [Contact]) -> [SidebarBlock] {
        let pinOrder = sections?.pinOrder ?? []
        if isSearching {
            return [SidebarBlock(section: nil, contacts: SidebarBlock.ordered(matching, pinOrder: pinOrder))]
        }
        return SidebarBlock.blocks(for: matching, in: sections?.sections ?? [], pinOrder: pinOrder)
    }

    /// Animated, so the chat is seen going to the top or back to its place.
    private func setPinned(_ isPinned: Bool, _ contact: Contact) {
        withAnimation(.smooth(duration: 0.25)) { sections?.setPinned(isPinned, contact) }
    }

    private func pinnedTiles(_ block: SidebarBlock, byID: [Contact.ID: Contact]) -> some View {
        let pinned = block.contacts.map(\.id)
        #if os(macOS)
            let hovered: Contact.ID? =
                if case .pin(let id) = dropTarget { id } else { nil }
            return PinnedTiles(
                contacts: block.contacts, byID: byID, selection: $selection, dropTarget: hovered,
                geometry: dragGeometry
            ) { rowMenu($0, pinned: pinned) }
        #else
            return PinnedTiles(contacts: block.contacts, byID: byID, selection: $selection) {
                rowMenu($0, pinned: pinned)
            }
        #endif
    }

    /// Moves pinned chat `id` to where `target` is. The tiles shown can be fewer than the pinned
    /// chats (the Unread filter, a snooze), so the move is made among all of them, or the ones not
    /// shown would drop to the end of the order.
    private func movePinned(_ id: Contact.ID, to target: Contact.ID) {
        withAnimation(.smooth(duration: 0.25)) { sections?.movePinned(id, to: target, among: allPinned) }
    }

    /// Every pinned chat in its order, whether the list shows it or not.
    private var allPinned: [Contact.ID] {
        SidebarBlock.ordered(contacts.filter(\.isPinned), pinOrder: sections?.pinOrder ?? []).map(\.id)
    }

    /// The rail has no heading to open a folded section with, so it folds nothing.
    func isFolded(_ block: SidebarBlock) -> Bool {
        showsHeadings && sections?.isFolded(block.id) == true
    }

    private func createSection(moving contact: Contact) {
        guard let section = sections?.create(moving: contact) else { return }
        // Search and the rail show no heading to type the name into.
        if !compact, !isSearching { renaming = section.id }
    }

    private func finishRenaming(_ section: ContactSection, to name: String) {
        if renaming == section.id { renaming = nil }
        sections?.rename(section, to: name, contacts: contacts)
    }

    @ViewBuilder private func list(
        _ blocks: [SidebarBlock], snoozed: [Contact], byID: [Contact.ID: Contact]
    ) -> some View {
        let jump = isSearching ? nil : UnreadJump.find(rows: rows(of: blocks), visible: visibleRows)
        ScrollViewReader { proxy in
            platformList(blocks, snoozed: snoozed, byID: byID)
                .overlay(alignment: jump?.isBelow == false ? .top : .bottom) {
                    if let jump {
                        UnreadPill(jump: jump, compact: compact) {
                            withAnimation(.smooth(duration: 0.3)) { proxy.scrollTo(jump.target, anchor: .center) }
                        }
                        #if os(macOS)
                            .railHoverPill(compact)
                        #endif
                        .padding(.vertical, 10)
                    }
                }
                .animation(.smooth(duration: 0.2), value: jump)
                .onChange(of: renaming) { _, section in
                    if let section { withAnimation { proxy.scrollTo(section) } }
                }
                .onChange(of: selection) { renaming = nil }
        }
    }

    @ViewBuilder private func platformList(
        _ blocks: [SidebarBlock], snoozed: [Contact], byID: [Contact.ID: Contact]
    ) -> some View {
        #if os(macOS)
            // A plain stack instead of `List`, so the selected row gets the light grey pill from the
            // mockups rather than the system accent highlight. Arrow keys move the selection.
            let shown = blocks.flatMap { isFolded($0) ? [] : $0.contacts }
            // Without headings an empty block shows nothing, and the Unread filter leaves empty
            // sections out.
            let visible = blocks.filter { (showsHeadings && !isFiltering) || !$0.contacts.isEmpty }
            ScrollView {
                LazyVStack(spacing: 4) {
                    if !compact, let report = crashOffer.shown {
                        CrashReportCard(
                            report: report, compact: compact, onGone: { crashOffer.gone() },
                            onShareHold: { crashOffer.holdForShare() }
                        )
                        .padding(.bottom, 4)
                        .transition(.move(edge: .top).combined(with: .opacity))
                    }
                    if let waiting = shownWaiting {
                        WaitingEntryRow(entry: waiting, compact: compact).padding(.bottom, 4)
                    }
                    if isFiltering, !compact { filterBar }
                    ForEach(visible) { block in
                        blockView(block, byID: byID, isFirst: block.id == visible.first?.id)
                    }
                    if !snoozed.isEmpty {
                        VStack(spacing: 4) {
                            snoozedHeading(snoozed)
                            if showsSnoozed {
                                ForEach(snoozed) { row($0, byID: byID) }
                            }
                        }
                        .padding(.top, 8)
                    }
                }
                .padding(.horizontal, compact ? 6 : 10)
                .padding(.vertical, 6)
                .animation(.smooth(duration: 0.2), value: crashOffer.shown?.id)
                .coordinateSpace(.named(SidebarDragGeometry.space))
                .overlay {
                    if !isSearching {
                        let rules = SidebarDropRules(blocks: visible, isGrouped: isGrouped, geometry: dragGeometry)
                        SidebarDropLayer(
                            target: { id, point in
                                contacts.first { $0.id == id }.flatMap { rules.target(for: $0, at: point) }
                            },
                            highlighted: $dropTarget
                        ) { id, target in
                            drop(id, on: target, in: visible)
                        }
                    }
                }
            }
            // The conversation's thin knob, not the system's wide scroller; none in the rail.
            .scrollPosition($scrollPosition)
            .scrollKnob($scrollPosition, hidden: compact)
            .focusable()
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { moveSelection(by: 1, in: shown) }
            .onKeyPress(.upArrow) { moveSelection(by: -1, in: shown) }
            .background(Theme.window)
            .railHoverVisible(compact)
        #else
            List(selection: $selection) {
                if let report = crashOffer.shown {
                    Section {
                        CrashReportCard(
                            report: report, onGone: { crashOffer.gone() },
                            onShareHold: { crashOffer.holdForShare() }
                        )
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                        .listRowSeparator(.hidden)
                        .listRowBackground(Color.clear)
                        .selectionDisabled()
                    }
                    .transition(.move(edge: .top).combined(with: .opacity))
                }
                if let waiting = shownWaiting {
                    Section {
                        WaitingEntryRow(entry: waiting).selectionDisabled()
                    }
                }
                if isFiltering {
                    Section { filterBar }
                }
                ForEach(blocks.filter { !isFiltering || !$0.contacts.isEmpty }) { block in
                    if block.isPinned {
                        Section {
                            pinnedTiles(block, byID: byID)
                                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                                .listRowSeparator(.hidden)
                                .selectionDisabled()
                        }
                    } else {
                        Section {
                            if !isFolded(block) {
                                if showsHeadings, block.contacts.isEmpty { emptyHint(.phone) }
                                ForEach(block.contacts) { contact in phoneRow(contact, byID: byID) }
                            }
                        } header: {
                            if showsHeadings { heading(block) }
                        }
                    }
                }
                if !snoozed.isEmpty {
                    Section {
                        if showsSnoozed {
                            ForEach(snoozed) { contact in phoneRow(contact, byID: byID) }
                        }
                    } header: {
                        snoozedHeading(snoozed)
                    }
                }
                if searchesMessages { messageSection(byID: byID) }
            }
            // Full-width rows, like Messages' list of conversations.
            .listStyle(.plain)
            .animation(.smooth(duration: 0.2), value: crashOffer.shown?.id)
        #endif
    }

    #if os(iOS)
        /// A row, with the same choices as its menu in its swipe actions.
        private func phoneRow(_ contact: Contact, byID: [Contact.ID: Contact]) -> some View {
            ContactRow(contact: contact, members: Self.members(of: contact, in: byID))
                .tag(contact.id)
                .contextMenu { rowMenu(contact) }
                .modifier(
                    SidebarSwipes(
                        contact: contact, canPin: sections != nil, setPinned: { setPinned($0, contact) },
                        snooze: { snoozing = contact },
                        hide: contact.kind == .agent && botEditing != nil && botEditing?.unavailable == nil
                            ? { botEdit = .hide(contact) } : nil)
                )
                .onScrollVisibilityChange(threshold: 0.6) { setVisible(contact.id, $0) }
                .onDisappear { visibleRows.remove(contact.id) }
        }

        /// Under the chats: each message that matches, which opens its chat at that message.
        private func messageSection(byID: [Contact.ID: Contact]) -> some View {
            Section {
                if messages.isEmpty, status != .searching {
                    Text("No messages match “\(term)”").foregroundStyle(.secondary)
                }
                ForEach(messages) { hit in
                    if let contact = byID[hit.contactID] {
                        Button {
                            openMessage(hit)
                        } label: {
                            MessageHitRow(
                                hit: hit, contact: contact, members: Self.members(of: contact, in: byID),
                                avatarSize: 44
                            )
                            .padding(.vertical, 4)
                        }
                    }
                }
                if status != .idle { MessageSearchStatusLine(status: status) }
            } header: {
                Text("Messages")
            }
        }
    #endif

    private enum Hint { case mac, phone }

    private func emptyHint(_ hint: Hint) -> some View {
        Group {
            switch hint {
            case .mac: Text("Drag chats here")
            case .phone: Text("Touch and hold a chat to move it here")
            }
        }
        .scaledFont(size: 13)
        .foregroundStyle(Theme.secondaryInk)
        #if os(macOS)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
        #endif
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// A section's name, or in the middle of renaming it, a field. Other isn't a section, so
    /// it only folds.
    @ViewBuilder private func heading(_ block: SidebarBlock) -> some View {
        if let section = block.section, renaming == section.id {
            SectionNameField(name: section.name) {
                finishRenaming(section, to: $0)
            } cancel: {
                renaming = nil
            }
        } else {
            SectionHeader(
                title: block.section?.name ?? String(localized: "Other"), block: block,
                isFolded: isFolded(block)
            ) {
                withAnimation(.smooth(duration: 0.2)) { sections?.toggleFolded(block.id) }
            } actions: {
                if let section = block.section { sectionMenu(section, block: block) }
            }
        }
    }

    @ViewBuilder private func sectionMenu(_ section: ContactSection, block: SidebarBlock) -> some View {
        let list = sections?.sections ?? []
        Button("Rename") { renaming = section.id }
        Button("Move Up") { sections?.shift(section, by: -1) }
            .disabled(list.first?.id == section.id)
        Button("Move Down") { sections?.shift(section, by: 1) }
            .disabled(list.last?.id == section.id)
        Divider()
        Button("Delete", role: .destructive) {
            // A pinned chat is filed under it too, though it isn't listed there.
            if !contacts.contains(where: { $0.sectionID == section.id }) {
                sections?.delete(section, contacts: contacts)
            } else {
                deleting = section
            }
        }
    }

    /// Pin a chat, and where to file it. A pinned chat shows in no section, so it's filed again
    /// once it's unpinned. A tile moves among the other `pinned` chats; the rail and a search,
    /// which list them as rows, leave that out.
    @ViewBuilder private func rowMenu(_ contact: Contact, pinned: [Contact.ID] = []) -> some View {
        ChatLinkItems(chat: contact.id)
        if let readMarking, contact.kind == .agent || contact.hasUnread {
            readMarking.rowItem(for: contact)
        }
        // Bot Chats and rooms alike: a room's members can be just as chatty.
        ChatAlertsMenu(contact: contact)
        Divider()
        // A snoozed chat comes back before it's pinned or filed.
        if contact.snoozedUntil != nil {
            if let chatSnoozing { chatSnoozing.menuItems(for: contact) }
        } else if let sections {
            if contact.isPinned {
                Button("Unpin", systemImage: "pin.slash") { setPinned(false, contact) }
                if pinned.count > 1, let index = pinned.firstIndex(of: contact.id) {
                    Button("Move Left", systemImage: "arrow.left") {
                        movePinned(contact.id, to: pinned[index - 1])
                    }
                    .disabled(index == 0)
                    Button("Move Right", systemImage: "arrow.right") {
                        movePinned(contact.id, to: pinned[index + 1])
                    }
                    .disabled(index == pinned.count - 1)
                }
            } else {
                Button("Pin", systemImage: "pin") { setPinned(true, contact) }
                if let chatSnoozing { chatSnoozing.menuItems(for: contact) }
                if sections.sections.isEmpty {
                    Button("Move to New Section", systemImage: "folder.badge.plus") {
                        createSection(moving: contact)
                    }
                } else {
                    Menu("Move to Section", systemImage: "folder") {
                        ForEach(sections.sections.filter { $0.id != contact.sectionID }) { section in
                            Button(section.name) { sections.move(contact, to: section) }
                        }
                        Divider()
                        Button("New Section", systemImage: "folder.badge.plus") { createSection(moving: contact) }
                    }
                    if sections.sections.contains(where: { $0.id == contact.sectionID }) {
                        Button("Remove from Section", systemImage: "folder.badge.minus") {
                            sections.move(contact, to: nil)
                        }
                    }
                }
            }
        }
        if contact.kind == .agent, let botPausing {
            Divider()
            botPausing.menuItems(for: contact)
        }
        if contact.kind == .agent, let botEditing {
            Divider()
            BotMenuItems(contact: contact, editing: botEditing, edit: $botEdit)
        }
        if case .room = contact.kind, roomEditing != nil {
            Divider()
            Button("Rename Room") { roomEdit = .rename(contact) }
            Button("Delete Room", role: .destructive) { roomEdit = .delete(contact) }
        }
    }

    #if os(macOS)
        /// A heading and its rows, which together are where a dragged chat lands.
        private func blockView(_ block: SidebarBlock, byID: [Contact.ID: Contact], isFirst: Bool) -> some View {
            VStack(spacing: 4) {
                if block.isPinned, !compact {
                    pinnedTiles(block, byID: byID).padding(.bottom, 6)
                } else {
                    if showsHeadings, !block.isPinned {
                        heading(block)
                    } else if compact, !isFirst {
                        Divider().overlay(Theme.border).padding(.vertical, 4)
                    }
                    if !isFolded(block) {
                        if showsHeadings, block.contacts.isEmpty { emptyHint(.mac) }
                        ForEach(block.contacts) { row($0, byID: byID) }
                    }
                }
            }
            .padding(.top, showsHeadings && !isFirst ? 8 : 0)
            .onGeometryChange(for: CGRect.self) {
                $0.frame(in: .named(SidebarDragGeometry.space))
            } action: {
                dragGeometry.blocks[block.id] = $0
            }
            .background(
                dropTarget == .block(block.id) ? Theme.selection : .clear, in: RoundedRectangle(cornerRadius: 12)
            )
        }

        /// Does what `SidebarDropRules` said dropping chat `id` on `target` would.
        private func drop(_ id: Contact.ID, on target: SidebarDropTarget, in blocks: [SidebarBlock]) {
            guard let sections, let contact = contacts.first(where: { $0.id == id }) else { return }
            let pinned = allPinned
            withAnimation(.smooth(duration: 0.25)) {
                switch target {
                case .pin(let other) where contact.isPinned:
                    sections.movePinned(id, to: other, among: pinned)
                case .pin(let other):
                    sections.setPinned(true, contact, at: other)
                case .block(SidebarBlock.pinnedID):
                    sections.setPinned(true, contact)
                case .block(let blockID):
                    if contact.isPinned { sections.setPinned(false, contact) }
                    if isGrouped, let block = blocks.first(where: { $0.id == blockID }) {
                        sections.move(contact, to: block.section)
                    }
                }
            }
        }

        @ViewBuilder private func row(_ contact: Contact, byID: [Contact.ID: Contact]) -> some View {
            let isSelected = contact.id == selection
            let members = Self.members(of: contact, in: byID)
            let row = Button {
                selection = contact.id
            } label: {
                ContactRow(contact: contact, members: members, compact: compact)
                    .padding(.horizontal, compact ? 6 : 10)
                    .padding(.vertical, 4)
                    .background(
                        isSelected ? Theme.selection : .clear, in: RoundedRectangle(cornerRadius: 12)
                    )
                    .hoverHighlight(in: RoundedRectangle(cornerRadius: 12))
                    .railHover(contact, members: members, enabled: compact)
                    .contentShape(RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(OpensOnPress { selection = contact.id })
            // ⌘-double-click opens the chat in a window of its own, as a Finder folder in a new tab.
            .simultaneousGesture(
                TapGesture(count: 2).modifiers(.command).onEnded { chatLinking?.openWindow?(contact.id) },
                isEnabled: chatLinking?.openWindow != nil
            )
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .contextMenu { rowMenu(contact) }
            .onScrollVisibilityChange(threshold: 0.6) { setVisible(contact.id, $0) }
            .onDisappear { visibleRows.remove(contact.id) }
            .overlay {
                // A snoozed chat stays put until it comes back.
                if !isSearching, contact.snoozedUntil == nil {
                    SidebarDragSource(id: contact.id) {
                        ContactRow(contact: contact, members: members, compact: true)
                    }
                }
            }
            // The rail shows the pinned chats as rows, which take another pinned chat's place.
            if contact.isPinned, !isSearching {
                row.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named(SidebarDragGeometry.space))
                } action: {
                    dragGeometry.pins[contact.id] = $0
                }
            } else {
                row
            }
        }

        private func moveSelection(by offset: Int, in ordered: [Contact]) -> KeyPress.Result {
            guard !ordered.isEmpty else { return .ignored }
            let current = ordered.firstIndex { $0.id == selection }
            let next = current.map { min(max($0 + offset, 0), ordered.count - 1) } ?? 0
            selection = ordered[next].id
            return .handled
        }
    #endif

    static func members(of contact: Contact, in byID: [Contact.ID: Contact]) -> [Contact] {
        guard case .room(let memberIDs) = contact.kind else { return [] }
        return memberIDs.compactMap { byID[$0] }
    }
}
