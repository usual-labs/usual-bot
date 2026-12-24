import HermesKit
import SwiftUI

/// The quick message panel: pick an agent or room, send, and read the answer without leaving what
/// you're doing. Below the message box, anything waiting on your decision.
public struct QuickMessageView: View {
    let model: AppModel
    /// Changes each time the panel is shown: it starts a new message unless an answer is coming.
    let shownAt: Date
    /// What you've added from the screen (Mac); `nil` where the panel can't take from it.
    let screen: ScreenContext?
    let openChat: (Contact.ID) -> Void
    let close: () -> Void
    /// Report a Problem from an error's Report link: the panel closes for the main app's window.
    let reportProblem: (@MainActor (ErrorCode?) -> Void)?

    public init(
        model: AppModel, shownAt: Date, screen: ScreenContext? = nil, openChat: @escaping (Contact.ID) -> Void,
        close: @escaping () -> Void, reportProblem: (@MainActor (ErrorCode?) -> Void)? = nil
    ) {
        self.model = model
        self.shownAt = shownAt
        self.screen = screen
        self.openChat = openChat
        self.close = close
        self.reportProblem = reportProblem
    }

    /// Who the last quick message went to; the panel starts there.
    @AppStorage(AppModel.quickRecipientKey) var recipientID: Contact.ID?
    /// The conversation you started from the panel; `nil` while writing a new message.
    @State var sent: Sent?
    @State var text = ""
    /// A message held until its chat opens.
    @State var queued: Queued?
    /// Why the last message didn't send; it's still in the box.
    @State var problem: String?
    /// Pictures from the screen going up to the gateway.
    @State var uploading = false
    /// Long pastes, as text files to send with the message (`PastedText`).
    @State var pastes: [Attachment] = []
    @State var longPaste = LongPaste()
    @FocusState private var fieldFocused: Bool
    /// The picture viewer is open, and takes Esc.
    @State private var showsPicture = false
    #if os(macOS)
        @State private var input = TypingFocus.Input()
    #endif

    /// Where a conversation stood when you sent into it: the answer shows what came after.
    struct Sent: Equatable {
        let contactID: Contact.ID
        let start: Int
    }

    struct Queued: Equatable {
        let contactID: Contact.ID
        let text: String
        /// Pictures and long pastes, still in the box until they're up.
        var files: [Attachment] = []
    }

    public var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 0) {
                if let sent, let contact = contacts.first(where: { $0.id == sent.contactID }) {
                    answerHeader(contact)
                    QuickAnswer(model: model, contact: contact, start: sent.start, agents: agentsByProfile)
                        .environment(\.chatContact, contact.kind == .agent ? contact : nil)
                        .environment(\.mediaProfile, contact.details?.profile ?? contact.id)
                        // Too small for a file: it opens beside the chat in the main window.
                        .environment(
                            \.openFile,
                            FileOpener(place: "main window, \(contact.id)") { file in
                                model.requestedFile = FileRequest(
                                    contactID: contact.id, source: file.source, name: file.name, profile: file.profile)
                                openChat(contact.id)
                            })
                    messageField(placeholder: answerPlaceholder(contact))
                } else {
                    recipientRow
                    messageField(placeholder: String(localized: "Message \(recipient?.name ?? "")"))
                    WaitingOnYou(model: model, contacts: contacts, openChat: openChat)
                    keyHints
                }
            }
            .zoomedFrame(width: 640)
            .environment(\.bubblesOnGlass, true)
            // Liquid Glass over whatever's behind the panel, as Spotlight floats.
            .glassBehind(in: RoundedRectangle(cornerRadius: 24))
            Spacer(minLength: 0)
        }
        .tint(Theme.ink)
        .padding(.horizontal, 40)
        .padding(.top, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        // A click beside the panel dismisses it, as clicking away does.
        .background(Color.clear.contentShape(Rectangle()).onTapGesture(perform: close))
        .onAppear(perform: appeared)
        .onChange(of: shownAt) { appeared() }
        .onChange(of: queuedReadiness) { _, readiness in sendQueued(readiness) }
        .onChange(of: model.link) { _, link in
            guard case .online = link else { return }
            problem = nil
            // Chats open only while online, so one asked for while connecting opens now.
            if let contact = queuedContact, model.room(for: contact) == nil { model.openThread(for: contact) }
        }
        .onChange(of: recipientID) { problem = nil }
        #if os(macOS)
            .onChange(of: screen?.status) { _, status in
                if let words = ScreenContextStatus.announcement(status) {
                    AccessibilityNotification.Announcement(words).post()
                }
            }
            .onChange(of: screen?.clips.count ?? 0) { before, after in
                guard after > before else { return }
                AccessibilityNotification.Announcement(String(localized: "Added to your message")).post()
            }
        #endif
        .appPreferences()
        .environment(\.botPictures, model.pictures)
        // Offline, an approval's answer couldn't reach its Bot (`WaitingRow`).
        .environment(\.gatewayOnline, model.isOnline)
        .environment(\.media, model.media)
        .environment(\.trackedLinks, model.trackedLinks)
        .environment(\.playbackScope, "panel")
        // A widget runs in the chat, which the panel is too small and short-lived for.
        .environment(\.runsWidgets, false)
        .environment(\.reportProblem, reportProblem.map(ReportProblemAction.init))
        // Waiting pictures and a reply's pictures open here, not in the older sheet.
        .pictureViewer(
            library: LibraryReading(model), chatName: { id in contacts.first { $0.id == id }?.name ?? "" },
            isShown: $showsPicture, showInChat: { _, _ in }
        )
        #if os(macOS)
            .onExitCommand { if !showsPicture { close() } }
        #endif
    }

    // MARK: - Composing

    /// Agents and rooms, in sidebar order.
    var contacts: [Contact] {
        model.sections.ordered(model.sidebarContacts)
    }

    var recipient: Contact? {
        // A Bot renamed on the gateway stays the one you last wrote to.
        let id = recipientID.map(model.currentID(for:))
        return contacts.first { $0.id == id } ?? contacts.first
    }

    /// With hidden Bots, which still speak in rooms.
    private var agentsByProfile: [Contact.ID: Contact] {
        Dictionary(
            (contacts + model.hiddenBots).filter { $0.kind == .agent }.map { ($0.id, $0) },
            uniquingKeysWith: { first, _ in first })
    }

    private var recipientRow: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 14) {
                ForEach(contacts) { contact in
                    RecipientButton(
                        contact: contact, members: members(of: contact), isSelected: contact.id == recipient?.id
                    ) { recipientID = contact.id }
                }
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 6)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Send to"))
    }

    private func members(of contact: Contact) -> [Contact] {
        guard case .room(let ids) = contact.kind else { return [] }
        return ids.compactMap { agentsByProfile[$0] }
    }

    /// While a card waits in the answer, the box says to answer it. The panel's Return sends,
    /// so it doesn't offer Return for Allow once.
    private func answerPlaceholder(_ contact: Contact) -> String {
        let waiting =
            model.room(for: contact).map { !$0.approvals.isEmpty } ?? !model.thread(for: contact).approvals.isEmpty
        return waiting ? String(localized: "Answer the card above") : String(localized: "Reply to \(contact.name)")
    }

    private func messageField(placeholder: String) -> some View {
        VStack(spacing: 0) {
            #if os(macOS)
                if let screen { ScreenClipChips(screen: screen) }
            #endif
            if !pastes.isEmpty {
                AttachmentChips(attachments: $pastes) { paste, words in
                    pastes.removeAll { $0.id == paste.id }
                    longPaste.expect(text + words)
                    text += words
                    fieldFocused = true
                }
                .padding(.horizontal, 12)
                .padding(.top, 6)
            }
            messageBox(placeholder: placeholder)
            #if os(macOS)
                if let screen { ScreenContextStatus(screen: screen) }
            #endif
            QuickSendStatus(waitingFor: queuedContact?.name, problem: problem) {
                // Files wait with the box as it was, so only words come back.
                if text.isEmpty, let queued, queued.files.isEmpty { text = queued.text }
                queued = nil
            }
        }
    }

    private func messageBox(placeholder: String) -> some View {
        HStack(spacing: 8) {
            #if os(macOS)
                if let screen { ScreenGrabMenu(screen: screen).padding(.leading, -8) }
            #endif
            TextField(placeholder, text: $text)
                .textFieldStyle(.plain)
                .textInputTint()
                .scaledFont(size: 17)
                .focused($fieldFocused)
                #if os(iOS)
                    // The Mac sends from its keys below: there `onSubmit` can come for the Return
                    // that finished composing, when the text isn't marked any more.
                    .onSubmit(submit)
                #endif
                .onChange(of: text) { old, new in
                    guard
                        let paste = longPaste.changed(
                            from: old, to: new, owner: "panel", typing: fieldFocused && takesPastes)
                    else { return }
                    pastes.append(paste.attachment)
                    text = paste.restore
                }
                .undoesLongPaste(enabled: longPaste.undo != nil && fieldFocused) {
                    guard let undo = longPaste.takeUndo(text: text, attachments: pastes) else { return false }
                    pastes.removeAll { $0.id == undo.attachmentID }
                    text = undo.after
                    return true
                }
                #if os(macOS)
                    .onKeyPress(.tab, phases: .down) { press in
                        guard sent == nil else { return .ignored }
                        recipientID = Self.cycle(
                            contacts.map(\.id), from: recipient?.id, by: press.modifiers.contains(.shift) ? -1 : 1)
                        return .handled
                    }
                    // Return, ⌘Return and Enter first finish what an input method is composing.
                    .onKeyPress(.return, phases: .down) { press in
                        guard !input.isComposing else { return .ignored }
                        guard press.modifiers.contains(.command) else {
                            // ⌥Return and ⌃Return go to the field, as before.
                            guard press.modifiers.isDisjoint(with: [.option, .control]) else { return .ignored }
                            submit()
                            return .handled
                        }
                        guard let id = sent?.contactID ?? recipient?.id else { return .ignored }
                        openChat(id)
                        return .handled
                    }
                    .onKeyPress(KeyEquivalent("\u{3}"), phases: .down) { press in
                        guard MessageBox.enter(press), !input.isComposing else { return .ignored }
                        submit()
                        return .handled
                    }
                #endif
            Button(action: submit) {
                Group {
                    if uploading {
                        ProgressView().controlSize(.small).tint(Theme.primaryInk)
                    } else {
                        Image(systemName: "arrow.up")
                    }
                }
                .zoomedFont(size: 14, weight: .bold)
                .foregroundStyle(Theme.primaryInk)
                .zoomedFrame(width: 36, height: 36)
                .background(Theme.primary, in: Circle())
                .contentShape(Circle())
            }
            .buttonStyle(.clickable)
            .opacity(canSubmit || uploading ? 1 : 0.35)
            .disabled(!canSubmit)
            .macTip(
                uploading ? String(localized: "Sending") : String(localized: "Send"),
                shortcut: uploading ? nil : TipShortcut(.return, modifiers: []), hint: false
            )
            .accessibilityLabel(uploading ? Text("Sending") : Text("Send"))
        }
        .padding(.leading, 18)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        // A field on the glass, not glass on glass.
        .background(.fill.tertiary, in: Capsule())
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 14)
        #if os(macOS)
            .readsComposing(input)
        #endif
    }

    private var keyHints: some View {
        VStack(spacing: 0) {
            Divider()
            HStack(spacing: 18) {
                KeyHint(key: "⇥", label: String(localized: "Next chat"))
                KeyHint(key: "↵", label: String(localized: "Send"))
                KeyHint(key: "⌘↵", label: String(localized: "Open chat"))
                Spacer()
                KeyHint(key: "esc", label: String(localized: "Close"))
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 10)
        }
    }

    // MARK: - Answering

    private func answerHeader(_ contact: Contact) -> some View {
        HStack(spacing: 12) {
            switch contact.kind {
            case .agent: AgentAvatar(contact: contact, size: 32)
            case .room: RoomAvatar(members: members(of: contact), size: 32, activity: contact.activity)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(contact.name)
                    .scaledFont(size: 15, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                if contact.pausedSince != nil {
                    Text("Paused. Messages still reach it.")
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                } else if let about = contact.details?.description?.nonEmpty {
                    Text(about)
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Button {
                openChat(contact.id)
            } label: {
                HStack(spacing: 8) {
                    Text("Open Chat")
                    KeyCap(key: "⌘↵")
                }
            }
            .buttonStyle(.clickable(.bordered))
            .buttonBorderShape(.capsule)
        }
        .padding(.leading, 20)
        .padding(.trailing, 14)
        .padding(.vertical, 14)
        .overlay(alignment: .bottom) { Divider() }
    }

    /// The panel closed: what played in it stops. (It's hidden, not removed, so its views don't
    /// disappear.)
    public static func panelClosed() {
        MediaPlayback.shared.stop(in: "panel")
    }

    /// Each time the panel opens: a new message, unless the last answer is still coming.
    private func appeared() {
        longPaste.begin("panel")
        if let sent, !isAnswering(sent) { self.sent = nil }
        fieldFocused = true
    }

    private func isAnswering(_ sent: Sent) -> Bool {
        guard let contact = contacts.first(where: { $0.id == sent.contactID }) else { return false }
        if let room = model.room(for: contact) { return room.activity != .idle }
        // Its reply, not the Bot's background work, which can go on long after.
        let thread = model.thread(for: contact)
        return thread.activity == .needsYou || thread.state.isRunning || thread.goalPhase == .working
    }

    /// The next recipient for ⇥ (or the previous for ⇧⇥), wrapping around.
    nonisolated static func cycle(_ ids: [Contact.ID], from current: Contact.ID?, by step: Int) -> Contact.ID? {
        guard !ids.isEmpty else { return nil }
        let index = current.flatMap { ids.firstIndex(of: $0) } ?? 0
        return ids[(index + step + ids.count) % ids.count]
    }
}

/// What came back since you sent from the panel: replies, the agent at work, and approvals.
private struct QuickAnswer: View {
    let model: AppModel
    let contact: Contact
    let start: Int
    let agents: [Contact.ID: Contact]
    @AppStorage(AppPreferences.advancedViewKey) private var showsTools = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let room = model.room(for: contact) {
                    roomAnswer(room)
                } else {
                    chatAnswer(model.thread(for: contact))
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
        }
        .thinScroller()
        .frame(maxHeight: 380)
        .fixedSize(horizontal: false, vertical: true)
        .defaultScrollAnchor(.bottom, for: .sizeChanges)
    }

    @ViewBuilder private func chatAnswer(_ thread: ChatThread) -> some View {
        let items = thread.state.items
        // Another Bot's exchange folds here as in the chat, what it does inside it.
        let forABot = thread.state.isRunning && thread.turnIsForABot
        let rows = TranscriptView.rows(
            of: items, cardsAt: items.count, from: min(start, items.count), folding: BotExchange.all(in: items),
            showingTools: showsTools,
            keeping: showsTools ? [] : items.unansweredFailures(running: thread.state.isRunning))
        ForEach(rows.filter { $0.items != nil }, id: \.id) { row in
            switch row {
            case .item(let index, _):
                if let failure = thread.state.failure, failure.noticeID == items[index].id {
                    TurnFailureCard(thread: thread, failure: failure, agentName: contact.name)
                } else {
                    ItemView(
                        item: TranscriptView.shown(items, at: index), agentName: contact.name,
                        spokenTexts: TranscriptView.spokenTexts(in: items, at: index),
                        isWriting: thread.state.isRunning && index == items.count - 1)
                }
            case .exchange(let exchange, _):
                let running = forABot && exchange.items.upperBound == items.count
                BotExchangeLine(
                    exchange: exchange, items: items, agentName: contact.name, running: running)
            case .live, .cards:
                EmptyView()
            }
        }
        .environment(\.waitingAsks, thread.waitingAsks)
        if forABot {
            // Shown in the exchange's line.
        } else if thread.state.isRunning, thread.approvals.isEmpty, thread.questions.isEmpty, thread.secrets.isEmpty,
            thread.vaultPrompts.isEmpty, thread.connection == nil
        {
            WorkingRow(WorkingRow.words(for: thread.state))
        }
        ForEach(thread.lostTurns) { turn in
            LostTurnCard(turn: turn) { Task { await thread.discard(turn) } }
        }
        VaultCards(thread: thread, agentName: contact.name)
        if let card = thread.connection { ConnectCard(thread: thread, card: card, agentName: contact.name) }
        ForEach(thread.approvals) { approval in
            ApprovalCard(approval: approval, agentName: contact.name) { thread.answer(approval, with: $0) }
        }
        ForEach(thread.questions) { prompt in
            QuestionCard(
                prompt: prompt, agentName: contact.name, answer: { thread.answer(prompt, with: $0) },
                skip: { thread.skip(prompt) },
                answersFromBox: thread.questionTheBoxAnswers?.id == prompt.id)
        }
        ForEach(thread.secrets) { prompt in
            SecretCard(
                prompt: prompt, agentName: contact.name, isUnencrypted: thread.isLinkUnencrypted,
                answer: { thread.answer(prompt, with: $0) }, skip: { thread.skip(prompt) })
        }
    }

    @ViewBuilder private func roomAnswer(_ room: RoomThread) -> some View {
        ForEach(
            room.state.items.dropFirst(min(start, room.state.items.count)).filter { showsTools || !$0.isToolActivity }
        ) { item in
            ItemView(
                item: item, agentName: contact.name, author: item.memberID.flatMap { author(in: room, $0) },
                isWriting: room.isBusy && item.id == room.state.items.last?.id)
        }
        ForEach(room.pending) { message in
            UserBubble(text: message.text).opacity(0.6)
        }
        if room.isBusy {
            WorkingWords(text: replyingLine(room))
        }
        ForEach(room.approvals) { approval in
            ApprovalCard(approval: approval.prompt, agentName: room.state.name(approval.memberID)) {
                room.answer(approval, with: $0)
            }
        }
    }

    private func replyingLine(_ room: RoomThread) -> String {
        let names = room.working.sorted().map { author(in: room, $0)?.name ?? room.state.name($0) }
        if names.isEmpty { return String(localized: "Bots are replying…") }
        return String(localized: "\(ListFormatter.localizedString(byJoining: names)) replying…")
    }

    private func author(in room: RoomThread, _ memberID: String) -> MemberAuthor? {
        guard let member = room.state.anyMember(memberID) else { return nil }
        if let profile = member.profile, var agent = agents[profile] {
            agent.activity = .idle
            return MemberAuthor(name: agent.name, contact: agent)
        }
        return MemberAuthor(
            name: room.state.name(memberID), contact: Contact(id: member.profile ?? member.id, name: member.handle))
    }
}

/// An agent or room to send to: its avatar and name, ringed when picked.
private struct RecipientButton: View {
    let contact: Contact
    let members: [Contact]
    let isSelected: Bool
    let pick: () -> Void
    @State private var nameIsCut = false

    var body: some View {
        Button(action: pick) {
            VStack(spacing: 6) {
                Group {
                    switch contact.kind {
                    case .agent: AgentAvatar(contact: contact, size: 40)
                    case .room: RoomAvatar(members: members, size: 40, activity: contact.activity)
                    }
                }
                .padding(2)
                .overlay(Circle().strokeBorder(isSelected ? Theme.ink : .clear, lineWidth: 2))
                Text(contact.name)
                    .scaledFont(size: 12)
                    .foregroundStyle(isSelected ? Theme.ink : Theme.secondaryInk)
                    .lineLimit(1)
                    .readsCutShort($nameIsCut)
                    .zoomedFrame(maxWidth: 64)
            }
            .zoomedFrame(width: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        // The name under the picture is cut short past 64 pt; then the tooltip has all of it.
        .tip(nameIsCut ? contact.name : "", hint: false)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

private struct KeyHint: View {
    let key: String
    let label: String

    var body: some View {
        HStack(spacing: 6) {
            KeyCap(key: key)
            Text(label)
        }
        .scaledFont(size: 12)
        .foregroundStyle(Theme.secondaryInk)
    }
}

struct KeyCap: View {
    let key: String

    var body: some View {
        Text(key)
            .scaledFont(size: 12)
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 5))
    }
}

extension String {
    fileprivate var nonEmpty: String? { isEmpty ? nil : self }
}
