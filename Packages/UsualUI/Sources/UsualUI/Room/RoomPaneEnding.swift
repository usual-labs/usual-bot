import HermesKit
import SwiftUI

/// What sits after a room's newest message, shown only when the newest are (`TranscriptWindow`).
extension RoomPane {
    /// What goes after the newest message: what you're sending, who's replying, and the cards.
    @ViewBuilder var ending: some View {
        ForEach(room.pending) { message in
            VStack(alignment: .trailing, spacing: 6) {
                if !message.files.isEmpty {
                    Label(
                        message.files.count == 1
                            ? String(localized: "Sending \(message.files[0])…")
                            : String(localized: "Sending \(message.files.count) files…"),
                        systemImage: "paperclip"
                    )
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                }
                if !message.text.isEmpty { UserBubble(text: message.text) }
            }
            .opacity(0.6)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(Text("Sending: \(message.text)"))
            .transition(Self.pendingArrival)
        }
        ForEach(room.working.sorted(), id: \.self) { memberID in
            if let author = author(memberID) {
                // A lead's first turn on a message picks who answers it; the reply comes after.
                let picking = memberID == room.leadID && memberID == room.state.choosingLead
                replyingRow(
                    picking
                        ? String(localized: "\(author.name) is picking who answers…")
                        : String(localized: "\(author.name) is replying…"),
                    since: room.workingSince[memberID]
                ) {
                    AgentAvatar(contact: author.contact.with(activity: .working), size: 24, showsStatus: false)
                }
            }
        }
        if room.isBusy, room.working.isEmpty {
            // An older gateway says only that someone is answering, not who.
            replyingRow(String(localized: "Bots are replying…")) { RoomAvatar(members: members, size: 24) }
        }
        ForEach(room.approvals) { approval in
            ApprovalCard(
                approval: approval.prompt, agentName: author(approval.memberID)?.name ?? approval.memberID,
                showsKeys: approval.id == room.approvals.first?.id
            ) { room.answer(approval, with: $0) }
            #if os(macOS)
                .onGeometryChange(for: CGFloat.self, of: \.size.height) { answeredCards.note(approval.id, $0) }
            #endif
        }
        ForEach(room.retries, id: \.self) { taskID in
            RetryCard(
                agentName: room.retryMember(taskID).flatMap { author($0)?.name },
                canRetry: !room.unretryable.contains(taskID),
                othersBusy: room.dismissStopsOthers(taskID)
                    && (room.isBusy || !room.pending.isEmpty || room.retries.count > 1),
                reason: room.retryReason(taskID),
                retry: { room.retry(taskID) },
                dismiss: { room.dismiss(taskID) })
        }
        if let pause = shownPause {
            PauseCard(
                limit: pause.limit, left: room.continuesLeft(pause), unavailable: roomEditing?.unavailable,
                canContinue: room.canSend, carryOn: { room.carryOn(pause) },
                leave: { room.leavePaused(pause) })
        }
    }

    /// The paused discussion, once the room is quiet. A reply that didn't finish comes first: it
    /// holds the room, and two cards with a way to carry on would be one too many.
    var shownPause: PausedDiscussion? {
        room.retries.isEmpty && room.approvals.isEmpty && !room.isBusy && room.pending.isEmpty ? room.pause : nil
    }

    /// Your message on its way: there at once on iPhone, rising out of the box on the Mac.
    private static var pendingArrival: AnyTransition {
        #if os(iOS)
            .identity
        #else
            .rise
        #endif
    }

    /// `since`: when the gateway says the member's turn began, for how long it has gone.
    private func replyingRow(_ text: String, since: Date? = nil, @ViewBuilder avatar: () -> some View) -> some View {
        HStack(spacing: 8) {
            avatar()
            WorkingWords(text: text)
            if let since { ReplyElapsed(since: since) }
        }
        .padding(.leading, 8)
    }
}
