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
    @AppStorage(AppModel.quickRecipientKey) private var recipientID: Contact.ID?
    /// The conversation you started from the panel; `nil` while writing a new message.
    @State private var sent: Sent?
    @State private var text = ""
    /// A message held until its chat opens.
    @State private var queued: Queued?
    /// Why the last message didn't send; it's still in the box.
    @State private var problem: String?
    /// Pictures from the screen going up to the gateway.
    @State private var uploading = false
    /// Long pastes, as text files to send with the message (`PastedText`).
    @State private var pastes: [Attachment] = []
    @State private var longPaste = LongPaste()
    @FocusState private var fieldFocused: Bool

    /// Where a conversation stood when you sent into it: the answer shows what came after.
    struct Sent: Equatable {
        let contactID: Contact.ID
        let start: Int
    }

    struct Queued: Equatable {
        let contactID: Contact.ID
        let text: String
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
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 24))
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
                AccessibilityNotification.Announcement(String(localized: "Added. It sends with your message.")).post()
            }
        #endif
        .appPreferences()
        .environment(\.botPictures, model.pictures)
        // Offline, an approval's answer couldn't reach its Bot (`WaitingRow`).
        .environment(\.gatewayOnline, model.isOnline)
        .environment(\.media, model.media)
        .environment(\.playbackScope, "panel")
        // A widget runs in the chat, which the panel is too small and short-lived for.
        .environment(\.runsWidgets, false)
        .environment(\.reportProblem, reportProblem.map(ReportProblemAction.init))
        #if os(macOS)
            .onExitCommand(perform: close)
        #endif
    }

    // MARK: - Composing

    /// Agents and rooms, in sidebar order.
    private var contacts: [Contact] {
        model.sections.ordered(model.sidebarContacts)
    }

    private var recipient: Contact? {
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
                if text.isEmpty, let queued { text = queued.text }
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
                .onSubmit(submit)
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
                    .onKeyPress(.return, phases: .down) { press in
                        guard press.modifiers.contains(.command), let id = sent?.contactID ?? recipient?.id else {
                            return .ignored
                        }
                        openChat(id)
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
                    Text("Paused. What you send still reaches it.")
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
                    Text("Open chat")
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

    // MARK: - Sending

    /// One message waits for its chat at a time. What you added from the screen can go alone.
    private var canSubmit: Bool {
        let clips = screen?.clips.isEmpty == false
        let words = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return (clips || words || !pastes.isEmpty) && queued == nil && !uploading
    }

    private func submit() {
        // Selected text is quoted into the message; pictures go as attachments.
        let (quoted, pictures) = ScreenContext.message(text, clips: screen?.clips ?? [])
        var message = quoted
        guard canSubmit, !message.isEmpty || !pictures.isEmpty || !pastes.isEmpty,
            let contact = sent.flatMap({ sent in contacts.first { $0.id == sent.contactID } }) ?? recipient
        else { return }
        problem = nil
        if model.room(for: contact) == nil { model.openThread(for: contact) }
        // Long pastes alone that can't go up now go as their text, which can wait or steer.
        let inlined = pictures.isEmpty && !pastes.isEmpty && !pastesGoAsFiles(to: contact)
        if inlined { message = PastedText.inline(message, pastes) }
        // Pictures and long pastes go up as files, now or not at all.
        guard pictures.isEmpty, pastes.isEmpty || inlined else {
            sendPictures(message, pictures + pastes, to: contact)
            return
        }
        switch readiness(of: contact) {
        case .ready: send(message, to: contact)
        case .opening: queued = Queued(contactID: contact.id, text: message)
        case .holds: guard hold(message, for: contact) else { return }
        case .blocked(let reason):
            problem = reason
            AccessibilityNotification.Announcement(reason).post()
            return
        }
        recipientID = contact.id
        text = ""
        screen?.clear()
        if inlined {
            pastes = []
            longPaste.forgetUndo()
        }
    }

    /// The panel's recipient: a room on a gateway older than Hermes 0.22.7 takes no files, so a
    /// long paste to it stays in the box, as in the main window.
    private var takesPastes: Bool {
        let contact = sent.flatMap { sent in contacts.first { $0.id == sent.contactID } } ?? recipient
        return contact.flatMap(model.room(for:))?.takesFiles ?? true
    }

    /// Whether long pastes can go up as files now: the chat is open and connected, and takes them.
    private func pastesGoAsFiles(to contact: Contact) -> Bool {
        guard case .ready = readiness(of: contact) else { return false }
        return picturesProblem(pastes, room: model.room(for: contact), contact: contact) == nil
    }

    private func send(_ message: String, to contact: Contact) {
        if let room = model.room(for: contact) {
            if sent == nil { sent = Sent(contactID: contact.id, start: room.state.items.count) }
            room.send(message)
        } else {
            let thread = model.thread(for: contact)
            if sent == nil { sent = Sent(contactID: contact.id, start: thread.state.items.count) }
            thread.send(message)
        }
    }

    /// Pictures and long pastes don't wait for a chat to open or for the gateway, as text can: they
    /// go now, or stay in the box with why. They leave the box once they're up.
    private func sendPictures(_ message: String, _ pictures: [Attachment], to contact: Contact) {
        let room = model.room(for: contact)
        let reason: String? =
            switch readiness(of: contact) {
            case .ready: picturesProblem(pictures, room: room, contact: contact)
            case .opening:
                String(localized: "The chat with \(contact.name) is still opening. Send again in a moment.")
            case .holds:
                String(localized: "You're offline, so it didn't send. Send it again once Usual Bot reconnects.")
            case .blocked(let reason): reason
            }
        if let reason {
            report(reason)
            return
        }
        let thread = room == nil ? model.thread(for: contact) : nil
        let start = room?.state.items.count ?? thread?.state.items.count ?? 0
        let typed = text
        let clipIDs = screen?.clips.map(\.id) ?? []
        let pasteIDs = pastes.map(\.id)
        uploading = true
        Task {
            let went: Bool
            if let room {
                went = await room.send(message, files: pictures)
            } else if let thread {
                went = await thread.send(message, attachments: pictures)
            } else {
                went = false
            }
            uploading = false
            guard went else {
                report(String(localized: "It didn't send. It's still here, so you can try again."))
                return
            }
            if sent == nil { sent = Sent(contactID: contact.id, start: start) }
            recipientID = contact.id
            // What you typed while it went up stays.
            if text == typed { text = "" }
            for id in clipIDs { screen?.remove(id) }
            pastes.removeAll { pasteIDs.contains($0.id) }
        }
    }

    /// Why pictures or long pastes can't go to `contact` now; `nil` when they can. Like text, they don't queue
    /// behind a running reply here.
    private func picturesProblem(_ pictures: [Attachment], room: RoomThread?, contact: Contact) -> String? {
        if let room {
            guard room.takesFiles else {
                return String(
                    localized:
                        "This gateway's rooms take text only. Remove the picture or pasted text to send to \(contact.name)."
                )
            }
            return RoomThread.filesProblem(pictures)
        }
        let thread = model.thread(for: contact)
        if thread.canSendAttachments { return nil }
        return thread.state.isRunning
            ? String(localized: "Files wait for \(contact.name)'s reply to finish. Send again once it has.")
            : String(localized: "\(contact.name) can't take files right now. Send again in a moment.")
    }

    private func report(_ reason: String) {
        problem = reason
        AccessibilityNotification.Announcement(reason).post()
    }

    /// Offline: the message waits in the chat, which shows it, and no answer is coming here yet.
    /// A command can't wait, so it stays in the box, with why. `false` when it didn't go.
    private func hold(_ message: String, for contact: Contact) -> Bool {
        let held = !message.hasPrefix("/")
        if held { model.thread(for: contact).send(message) }
        let note =
            held
            ? String(
                localized: "You're offline, so it waits in \(contact.name)'s chat and sends once Usual Bot reconnects.")
            : String(
                localized: "You're offline, and commands need the gateway. Send it again once Usual Bot reconnects.")
        problem = note
        AccessibilityNotification.Announcement(note).post()
        return held
    }

    private func readiness(of contact: Contact) -> QuickSend {
        if let room = model.room(for: contact) {
            return QuickSend.readiness(
                canSend: room.canSend, link: model.link, failure: room.phase.failure,
                roomServiceStopped: !room.driverRunning)
        }
        let thread = model.thread(for: contact)
        return QuickSend.readiness(
            canSend: thread.canSend, link: model.link, failure: thread.phase.failure, canHold: thread.canHold)
    }

    private var queuedContact: Contact? {
        queued.flatMap { queued in contacts.first { $0.id == queued.contactID } }
    }

    /// Watched while a message waits, so it goes as soon as its chat opens.
    private var queuedReadiness: QuickSend? {
        queuedContact.map(readiness(of:))
    }

    private func sendQueued(_ readiness: QuickSend?) {
        guard let queued, let contact = queuedContact, let readiness else { return }
        switch readiness {
        case .opening: return
        case .ready: send(queued.text, to: contact)
        case .holds:
            if !hold(queued.text, for: contact), text.isEmpty { text = queued.text }
        case .blocked(let reason):
            // Back in the box, with why.
            if text.isEmpty { text = queued.text }
            problem = reason
            AccessibilityNotification.Announcement(reason).post()
        }
        self.queued = nil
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
    @AppStorage(AppPreferences.showToolActivityKey) private var showsTools = true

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
            showingTools: showsTools)
        ForEach(rows.filter { $0.items != nil }, id: \.id) { row in
            switch row {
            case .item(let index, _):
                if let failure = thread.state.failure, failure.noticeID == items[index].id {
                    TurnFailureCard(thread: thread, failure: failure, agentName: contact.name)
                } else {
                    ItemView(
                        item: TranscriptView.shown(items, at: index), agentName: contact.name,
                        spokenTexts: TranscriptView.spokenTexts(in: items, at: index),
                        sources: ThreadState.sources(in: items, replyAt: index),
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
                    .zoomedFrame(maxWidth: 64)
            }
            .zoomedFrame(width: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        // The name under the picture is cut short past 64 pt.
        .help(contact.name)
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
