import HermesKit
import SwiftUI

/// The message box under a chat with one agent. The chat's model, thinking and context are in the
/// agent's profile (ChatModelSection), on iPhone and Mac alike. Return
/// sends. While the agent works, a message steers it, or waits in the queue above the box for the
/// reply to end, and the empty box's button stops it. Files go with a message between turns, or wait
/// with it in the queue.
struct Composer: View {
    let thread: ChatThread
    /// Whose chat this is, for its draft.
    let chatID: Contact.ID
    let agentName: String
    @Binding var attachments: [Attachment]
    @Binding var attachmentNotice: AttachmentNotice?
    @Binding var quotes: [QuotedMessage]
    /// The message of yours you're rewriting: Send replaces it, and removes what came after it.
    @Binding var editing: TranscriptItem.ID?
    /// Asks before an edit that removes more than the last exchange, or what the Bot acted in.
    var confirm: (RewindRequest) -> Void = { _ in }
    /// A call holds the microphone: no dictation or second call meanwhile.
    var inCall = false
    var startCall: (() -> Void)?
    /// The call, drawn in the box above its row (`MessageBox.tray`).
    var callTray: CallTray? = nil
    /// Opens What You've Allowed, from the line that says what's allowed in this chat.
    var showAllowed: (() -> Void)? = nil
    /// iPhone: the Bot's ask to come to its computer, shown first in the strip of bars. The Mac
    /// shows it over the box itself (`ThreadPane`).
    var computerAsk: ComputerAskCard? = nil
    @Environment(\.drafts) private var drafts
    @Environment(\.linkStatus) private var linkStatus
    @Environment(\.botPausing) private var pausing
    @AppStorage(PlanLimitNotice.dismissedKey) private var dismissedPlanLimits = ""
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    /// The text while you rewrite a message. Your draft waits meanwhile, and is back in
    /// the box once the edit is sent or stopped.
    @State private var edit = ""
    /// The link has been down long enough for the connection note.
    @State private var connectionNoted = false
    /// iPhone: "+N" shows every bar, not only the first.
    @State private var showsAllBars = false
    /// The limit notice's Switch Model has the model list open.
    @State private var picksModelForLimit = false
    #if os(iOS)
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        /// The chat's height over the keyboard (`ChatBars`) and the box's, at the accessibility
        /// sizes (`sideQuestionRoom`).
        @Environment(\.chatPaneHeight) private var paneHeight
        @State private var boxHeight: CGFloat = 0
    #endif

    var body: some View {
        // The goal, the queue, background work, branches and notices float above the box.
        VStack(alignment: .trailing, spacing: 0) {
            #if os(iOS)
                BarStrip(bars: bars, isOpen: $showsAllBars) { bar($0) }
            #else
                ForEach(bars, id: \.self) { bar($0).padding(.bottom, 6).showsOverComposer() }
            #endif
            // Long pastes alone go as their text, which can wait (`MessageBox.pastesGoAsText`).
            if thread.canHold || !thread.outbox.isEmpty, !attachments.isEmpty,
                !attachments.allSatisfy({ PastedText.isPasted($0.name) })
            {
                // Files go up to the gateway before their message, so they can't wait with it, nor
                // go ahead of what does.
                Text(
                    thread.canHold
                        ? LocalizedStringKey("Files stay here until you're connected.")
                        : LocalizedStringKey("Files go after the queued messages.")
                )
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 14)
                .padding(.bottom, 6)
                .showsOverComposer()
            }
            box
                #if os(iOS)
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { height in
                        guard dynamicTypeSize.isAccessibilitySize else { return }
                        boxHeight = height
                    }
                #endif
        }
        .connectionNoticeWait($connectionNoted)
        // Back to one bar when the others go, and in the next chat.
        .onChange(of: bars.count) { _, count in if count < 2 { showsAllBars = false } }
        .onChange(of: chatID) { showsAllBars = false }
        // The box stays as you switch chats, so each chat's models are asked for when it opens.
        .task(id: "\(chatID) \(thread.isAttached)") { await thread.loadModelsAndUsage() }
        // A reply uses up some of the subscription: read its limits again once it ends. Going to a
        // chat that isn't replying isn't one ending.
        .onChange(of: Running(chat: chatID, isRunning: thread.state.isRunning)) { old, new in
            if old.chat == new.chat, !new.isRunning { Task { await thread.refreshPlanLimits() } }
        }
        .onChange(of: editing) { if editing == nil { edit = "" } }
        // A queued message you edit puts its files back beside its text.
        .onChange(of: thread.returnedAttachments, initial: true) { _, returned in
            guard !returned.isEmpty else { return }
            attachments += returned
            thread.returnedAttachments = []
        }
        // Item IDs start over with each copy of the chat, so an edit can't outlast one.
        .onChange(of: thread.transcriptLoad) { editing = nil }
        .onChange(of: edited == nil) { _, gone in if gone { editing = nil } }
        // Another chat's queue and cards replace these at once rather than slide in.
        .transaction(value: chatID) { $0.animation = nil }
        .animation(.smooth(duration: 0.2), value: thread.sideQuestions)
        .animation(.smooth(duration: 0.2), value: thread.backgroundTasks)
        .animation(.smooth(duration: 0.2), value: thread.runningProcesses.map(\.id))
        .animation(.smooth(duration: 0.2), value: thread.showsBranches)
        .animation(.smooth(duration: 0.2), value: thread.queue)
        .animation(.smooth(duration: 0.2), value: thread.goal == nil)
        .animation(.smooth(duration: 0.2), value: thread.planLimitWarning)
        .animation(.smooth(duration: 0.2), value: thread.allowedInChat)
        .animation(.smooth(duration: 0.2), value: thread.hidesAllowedLine)
        .animation(.smooth(duration: 0.2), value: bars)
    }

    /// The bars that apply now, in their order (`ComposerBar`).
    private var bars: [ComposerBar] {
        var bars: [ComposerBar] = []
        if computerAsk != nil { bars.append(.computerAsk) }
        if connectionNoted, linkStatus.applies, !linkStatus.isOnline { bars.append(.connection) }
        if pausing?.pauses.isPaused(chatID) == true { bars.append(.paused) }
        if let warning = thread.planLimitWarning, !PlanLimitNotice.isDismissed(warning, in: dismissedPlanLimits) {
            bars.append(.planLimit)
        }
        if thread.goal != nil, thread.goalPhase != nil { bars.append(.goal) }
        if !thread.backgroundTasks.isEmpty { bars.append(.backgroundTasks) }
        if ComposerBar.showsProcesses(running: !thread.runningProcesses.isEmpty, advanced: advanced) {
            bars.append(.processes)
        }
        // Branches and allow rules are the Advanced view's: the rules stay in the Bot's Allowed page.
        if advanced, thread.showsBranches { bars.append(.branches) }
        for question in thread.sideQuestions {
            bars.append(.sideQuestion(question.id, answered: question.answer != .waiting))
        }
        if !thread.queuedOnGateway.isEmpty { bars.append(.queue) }
        if thread.stopFailure != nil { bars.append(.stopFailed) }
        if advanced, !thread.allowedInChat.isEmpty, !thread.hidesAllowedLine { bars.append(.allowed) }
        return ComposerBar.ordered(bars, onPhone: ComposerBar.onPhone)
    }

    /// Each bar's own view, as it shows alone.
    @ViewBuilder private func bar(_ bar: ComposerBar) -> some View {
        switch bar {
        case .computerAsk:
            if let computerAsk { computerAsk }
        case .connection:
            ConnectionNoticeBar(subject: String(localized: "\(agentName)'s chat"), asOf: thread.detachedAt)
        case .paused:
            PausedBar(chatID: chatID, agentName: agentName)
        case .planLimit:
            if let warning = thread.planLimitWarning {
                let switchable = thread.modelSwitchUnavailable == nil
                PlanLimitNotice(
                    warning: warning,
                    text: warning.chatText(
                        agentName: agentName, switchable: switchable, onFallback: thread.state.isReplyingOnFallback),
                    switching: switchable
                        ? .init(thread: thread, agentName: agentName, isOpen: $picksModelForLimit) : nil)
            }
        case .goal:
            if let goal = thread.goal, let phase = thread.goalPhase {
                // Opened in one chat, it stays closed in the next.
                GoalBar(thread: thread, goal: goal, phase: phase, agentName: agentName).id(chatID)
            }
        case .backgroundTasks:
            BackgroundTasksBar(tasks: thread.backgroundTasks)
        case .processes:
            // Opened in one chat, it stays closed in the next.
            ProcessesBar(thread: thread).id(chatID)
        case .branches:
            BranchesBar(branches: thread.branches).id(chatID)
        case .sideQuestion(let id, _):
            if let question = thread.sideQuestions.first(where: { $0.id == id }) {
                SideQuestionCard(question: question, room: sideQuestionRoom) { thread.dismiss(question) }
            }
        case .queue:
            QueuedMessages(thread: thread)
        case .stopFailed:
            StopFailedBar(thread: thread)
        case .allowed:
            AllowedInChat(commands: thread.allowedInChat, hide: thread.hideAllowedInChat, open: showAllowed)
        }
    }

    /// iPhone at the accessibility sizes: the most a side question's card may take.
    private var sideQuestionRoom: CGFloat? {
        #if os(iOS)
            guard dynamicTypeSize.isAccessibilitySize else { return nil }
            return Self.sideQuestionRoom(pane: paneHeight, box: boxHeight)
        #else
            nil
        #endif
    }

    /// The card and the box (a call's tray is inside it) keep to half of the chat's height over
    /// the keyboard, `pane`: the conversation keeps the other half, less its bars. That height
    /// changes as the keyboard comes and goes and the phone turns. What doesn't fit scrolls inside
    /// the card. `nil` until both are measured: the card then keeps the row's cap.
    nonisolated static func sideQuestionRoom(pane: CGFloat, box: CGFloat) -> CGFloat? {
        guard pane > 0, box > 0 else { return nil }
        return max(0, pane / 2 - box)
    }

    private var box: some View {
        MessageBox(
            conversation: chatID,
            text: Binding(
                get: { editing != nil ? edit : drafts?[chatID] ?? "" },
                set: { if editing != nil { edit = $0 } else { drafts?[chatID] = $0 } }),
            // Offline or reconnecting, a message waits in the chat and goes once it's back.
            placeholder: placeholder, isRunning: thread.state.isRunning, canSend: thread.canSend || thread.canHold,
            stopLabel: stopLabel,
            attaching: AttachmentSending(
                attachments: $attachments, notice: $attachmentNotice, canSend: thread.takesAttachments,
                isUploading: thread.isUploading,
                send: { await thread.send($0, attachments: $1) }, takesVoiceNotes: true),
            quotes: $quotes, editing: Binding(get: { editing != nil }, set: { if !$0 { editing = nil } }),
            // The reason an earlier message can't be replaced yet, in place of what would go.
            editingLabel: edited.map {
                (isLast($0) ? nil : thread.rewindUnavailable)
                    ?? RewindRequest.editingLabel(for: thread.rewindCost(of: $0))
            },
            startCall: thread.isAttached ? startCall : nil, inCall: inCall, tray: callTray,
            transcriptionProfile: thread.contactID,
            commands: SlashCommands(
                list: thread.commands, load: { Task { await thread.loadCommands() } },
                prefill: Binding(get: { thread.prefill }, set: { thread.prefill = $0 })),
            opensForTyping: true,
            queue: queue, approvalKeys: approvalKeys, send: send, stop: thread.stop)
    }

    /// Mac: the oldest approval waiting takes Return, 1 and 2 while the box is empty.
    private var approvalKeys: ApprovalKeys? {
        #if os(macOS)
            guard editing == nil, let approval = thread.approvals.first else { return nil }
            return ApprovalKeys(approval) { thread.answer(approval, with: $0) }
        #else
            nil
        #endif
    }

    /// An edit replaces the message and what follows it; it isn't one to queue.
    private struct Running: Equatable {
        let chat: Contact.ID
        let isRunning: Bool
    }

    private var queue: ((String) -> Void)? {
        guard thread.canQueue, editing == nil else { return nil }
        // ⌥Return with `/restart` alone does what Return does: Hermes refuses it as a command here.
        return { ChatThread.isRestart($0) ? thread.sendFromBox($0) : thread.enqueue($0) }
    }

    private var edited: TranscriptItem? {
        editing.flatMap { id in thread.state.items.first { $0.id == id } }
    }

    private func isLast(_ item: TranscriptItem) -> Bool { item.id == thread.lastSent?.id }

    private func send(_ text: String) {
        // An edit replaces what's on the gateway, so it can't wait: it stays in the box.
        if edited != nil, !thread.canSend {
            edit = text
            return
        }
        guard let item = edited else {
            editing = nil
            // The one place `/restart` restarts Hermes: typed here, alone (`ChatThread.sendFromBox`).
            return thread.sendFromBox(text)
        }
        guard thread.canRewind, let cost = thread.rewindCost(of: item) else {
            if isLast(item) {
                // A reply that started meanwhile can't be undone under it; the text goes as a new message.
                editing = nil
                thread.send(text)
            } else {
                // Steering the reply with words meant for an earlier point would make no sense: the
                // edit waits, and the box says for what.
                edit = text
            }
            return
        }
        if cost.needsConfirmation {
            // The box emptied as it sent; the text stays until you've said yes.
            edit = text
            confirm(RewindRequest(kind: .edit(item, text: text), cost: cost))
            return
        }
        editing = nil
        Task { await thread.edit(item, to: text) }
    }

    /// With a goal at work, the box's Stop ends only the reply: the goal bar's Stop Goal ends the goal.
    private var stopLabel: String {
        thread.goalPhase == .working
            ? String(localized: "Stop the reply, not the goal") : String(localized: "Stop \(agentName)")
    }

    private var placeholder: String {
        // The word the gateway's capsule, the chat's header and the profile use meanwhile.
        if !thread.isAttached {
            return thread.canHold
                ? String(localized: "Connecting… Messages queue") : String(localized: "Connecting…")
        }
        if let approval = thread.approvals.first { return ApprovalKeys.placeholder(for: approval) }
        if thread.questionTheBoxAnswers != nil { return String(localized: "Answer \(agentName)") }
        // Short: the box is narrow on iPhone, and a Bot's name can be long.
        if thread.state.isRunning { return String(localized: "Tell \(agentName) more") }
        return String(localized: "Ask \(agentName)")
    }
}

/// Someone you can @mention in a room.
struct Mention: Identifiable, Equatable {
    /// The handle the gateway routes by.
    let id: String
    let name: String
    let contact: Contact
}

extension EnvironmentValues {
    /// Where message boxes keep what's typed and not sent; without it nothing is kept.
    @Entry var drafts: Drafts?
}

#if os(iOS)
    extension EnvironmentValues {
        /// iPhone: the chat's height between the navigation bar and the keyboard or the home
        /// indicator (`ChatBars`).
        @Entry var chatPaneHeight: CGFloat = 0
    }
#endif
