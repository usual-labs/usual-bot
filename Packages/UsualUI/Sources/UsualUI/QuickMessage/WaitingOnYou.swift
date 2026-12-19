import HermesKit
import SwiftUI

/// Everything across chats and rooms that makes a sidebar dot: approvals answered in place, room
/// replies to try again, and the rest opening their chat. People asking to message the Bots on a
/// messaging app come last, under the main Bot, approved or denied in place. The ⌥Space panel
/// shows it under the message box; the sidebar's "Waiting on you" opens the same rows
/// (`WaitingSheet`), and the Mac's menu bar lists them too.
public struct WaitingOnYou: View {
    let model: AppModel
    let contacts: [Contact]
    let openChat: (Contact.ID) -> Void

    public var body: some View {
        let rows = Self.rows(model: model, contacts: contacts)
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("Waiting on you")
                    .zoomedFont(size: 12.5, weight: .semibold)
                    .foregroundStyle(Theme.secondaryInk)
                    .padding(.leading, 6)
                ForEach(rows) { row in
                    WaitingRow(row: row, openChat: openChat)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 14)
            .overlay(alignment: .top) { Divider() }
        }
    }

    /// Every row, in sidebar order.
    @MainActor public static func rows(in model: AppModel) -> [WaitingRow.Row] {
        rows(model: model, contacts: model.sections.ordered(model.sidebarContacts))
    }

    static func rows(model: AppModel, contacts: [Contact]) -> [WaitingRow.Row] {
        chatRows(model: model, contacts: contacts) + pairingRows(model)
    }

    private static func chatRows(model: AppModel, contacts: [Contact]) -> [WaitingRow.Row] {
        contacts.filter { $0.activity == .needsYou }.flatMap { contact -> [WaitingRow.Row] in
            if let room = model.room(for: contact) {
                return rows(in: room, contact: contact, agents: model.contacts, advanced: model.isAdvancedView)
            }
            let thread = model.thread(for: contact)
            let approvals = thread.approvals.map { approval in
                WaitingRow.Row(
                    id: approval.id, contact: contact,
                    title: ApprovalCard.heading(approval, agentName: contact.name),
                    detail: approval.waitingDetail(advanced: model.isAdvancedView),
                    action: .approve { thread.answer(approval, with: $0) })
            }
            let questions = thread.questions.map { prompt in
                WaitingRow.Row(
                    id: prompt.id, contact: contact, title: String(localized: "\(contact.name) has a question"))
            }
            let secrets = thread.secrets.map { prompt in
                WaitingRow.Row(
                    id: prompt.id, contact: contact, title: SecretCard.title(prompt, agentName: contact.name))
            }
            let vault = thread.vaultPrompts.map { prompt in
                WaitingRow.Row(
                    id: prompt.id, contact: contact,
                    title: String(localized: "\(contact.name) needs you for a sign-in"))
            }
            // Signing in to an app takes its card's steps, so it opens the chat.
            let apps = thread.connection.map { card in
                [WaitingRow.Row(id: card.request.id, contact: contact, title: connectTitle(card.request, contact))]
            }
            // The step is done on the Bot's computer, which the card in its chat opens.
            let computer = thread.computerAsk.map { ask in
                [
                    WaitingRow.Row(
                        id: ask.id, contact: contact,
                        title: String(localized: "\(contact.name) needs you at its computer"), detail: ask.why)
                ]
            }
            return approvals + questions + secrets + vault + (apps ?? []) + (computer ?? [])
        }
    }

    /// `agents` give each room request the face of the Bot asking.
    static func rows(
        in room: RoomThread, contact: Contact, agents: [Contact] = [], advanced: Bool
    ) -> [WaitingRow.Row] {
        let approvals = room.approvals.map { approval in
            let profile = room.state.anyMember(approval.memberID)?.profile
            let asker = String(localized: "\(room.state.name(approval.memberID)) in \(contact.name)")
            return WaitingRow.Row(
                id: approval.id, contact: contact, avatar: agents.first { $0.id == profile },
                title: ApprovalCard.heading(approval.prompt, agentName: asker),
                detail: approval.prompt.waitingDetail(advanced: advanced),
                action: .approve { room.answer(approval, with: $0) })
        }
        let retries = room.retries.map { taskID in
            room.unretryable.contains(taskID)
                ? WaitingRow.Row(
                    id: taskID, contact: contact,
                    title: String(localized: "A reply in \(contact.name) may not have finished"),
                    detail: String(localized: "Open the room to dismiss it."), action: .open)
                : WaitingRow.Row(
                    id: taskID, contact: contact, title: String(localized: "A reply in \(contact.name) didn't finish"),
                    detail: String(localized: "Trying again can repeat work it already did."),
                    action: .retry { room.retry(taskID) })
        }
        return approvals + retries
    }

    /// Pairing requests (Settings › Gateway › Messaging apps), with the main Bot's face: its
    /// messaging apps are the ones they asked on. None without a main Bot.
    @MainActor static func pairingRows(_ model: AppModel) -> [WaitingRow.Row] {
        guard let bot = model.messagingBot else { return [] }
        let apps = model.messaging
        return apps.requests.map { request in
            WaitingRow.Row(
                id: "pairing/\(request.id)", contact: bot,
                title: String(localized: "\(request.displayName) asks to message your Bots"),
                detail: MessagingText.asked(request, on: apps.name(of: request.platform)),
                action: .pairing(approve: { Task { await apps.approve(request) } }, deny: { apps.deny(request) }))
        }
    }

    private static func connectTitle(_ request: ConnectionRequest, _ contact: Contact) -> String {
        if request.isList { return String(localized: "\(contact.name) wants you to connect apps") }
        let names = request.targets.map(\.title).formatted(.list(type: .and))
        return String(localized: "\(contact.name) wants to connect \(names)")
    }
}

public struct WaitingRow: View {
    public struct Row: Identifiable {
        public enum Action {
            /// An approval, answered here.
            case approve((ApprovalPrompt.Choice) -> Void)
            /// A room reply that stopped partway, started again here.
            case retry(() -> Void)
            /// Someone asking to message the Bots on a messaging app, let in or turned down here.
            case pairing(approve: () -> Void, deny: () -> Void)
            /// Anything else, answered in its chat.
            case open
        }

        public let id: String
        public let contact: Contact
        /// Whose face the row shows when it isn't the chat's: the Bot asking in a room.
        public var avatar: Contact? = nil
        public let title: String
        /// The command an approval is for, or what to know before acting.
        public var detail: String?
        public var action = Action.open
    }

    let row: Row
    let openChat: (Contact.ID) -> Void
    /// Offline, an answer couldn't reach the Bot, so only Open works.
    @Environment(\.gatewayOnline) private var online

    public var body: some View {
        #if os(iOS)
            // A phone is too narrow for the buttons beside the text: they go under it.
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 12) {
                    AgentAvatar(contact: row.avatar ?? row.contact, size: 32)
                    text
                    Spacer(minLength: 0)
                }
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    buttons
                }
            }
            .padding(12)
            .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: 16))
        #else
            HStack(spacing: 12) {
                AgentAvatar(contact: row.avatar ?? row.contact, size: 28)
                text
                Spacer(minLength: 8)
                buttons
            }
            .padding(.vertical, 10)
            .padding(.leading, 12)
            .padding(.trailing, 10)
            // A row on the panel's glass.
            .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: 16))
        #endif
    }

    private var text: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(row.title)
                .zoomedFont(size: 13.5)
                .foregroundStyle(Theme.ink)
            if let detail = row.detail {
                Text(detail)
                    .zoomedFont(size: 12.5, design: isApproval ? .monospaced : .default)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
    }

    private var buttons: some View {
        Group {
            switch row.action {
            case .approve(let answer):
                // As on the approval card: Don't allow bordered, Allow once filled in ink, the default.
                Button("Don't Allow") { answer(.deny) }.buttonStyle(.clickable(.bordered))
                    .tip("Skips it. \(row.contact.name) is told and carries on.")
                    .disabled(!online)
                Button("Allow Once") { answer(.once) }.defaultAnswerButton()
                    .accessibilityHint(Text("This time only."))
                    .disabled(!online)
            case .retry(let retry):
                Button("Open") { openChat(row.contact.id) }.buttonStyle(.clickable(.bordered))
                Button("Try Again", action: retry).buttonStyle(.inkProminent)
                    .disabled(!online)
            case .pairing(let approve, let deny):
                Button("Deny", action: deny).buttonStyle(.clickable(.bordered))
                    .tip("Hides the request. Hermes drops it after an hour.")
                    .disabled(!online)
                Button("Approve", action: approve).buttonStyle(.inkProminent)
                    .tip("Lets them message your Bots on that app.")
                    .disabled(!online)
            case .open:
                Button("Open") { openChat(row.contact.id) }.buttonStyle(.inkProminent)
            }
        }
        .buttonBorderShape(.capsule)
        .controlSize(.large)
    }

    private var isApproval: Bool {
        if case .approve = row.action { return true }
        return false
    }
}
