import HermesKit
import SwiftUI

/// The Inbox in the Routines view: every Bot's routine results filed there, newest first, unread
/// in bold. Opening one is left to the caller, as with routines.
struct InboxList: View {
    let inbox: RoutineInbox
    let groups: [RoutineGroup]
    /// Reads every Bot's Inbox.
    let refresh: () async -> Void
    let open: (InboxResult) -> Void
    var opened: InboxResult.ID? = nil

    @Environment(\.gatewayOnline) private var isOnline

    var body: some View {
        Section {
            if inbox.results.isEmpty {
                switch inbox.phase {
                case .loading where isOnline:
                    ProfileLoading()
                case .failed(let message):
                    Text(message).foregroundStyle(Theme.secondaryInk)
                default:
                    Text("No results yet.").foregroundStyle(Theme.secondaryInk)
                }
            }
            ForEach(inbox.results) { result in
                Button {
                    open(result)
                } label: {
                    InboxRow(result: result, contact: contact(for: result))
                }
                .buttonStyle(.clickable)
                .listRowBackground(opened == result.id ? Theme.ink.opacity(0.08) : nil)
                .contextMenu { markButton(result) }
                #if os(iOS)
                    .swipeActions(edge: .leading) { markButton(result).tint(Theme.newLine) }
                #endif
            }
        } footer: {
            Text("Results from routines that post to the Inbox.")
        }
        // Every 30 seconds while it shows: a result filed, or read on another device.
        .task {
            while !Task.isCancelled {
                await refresh()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    private func markButton(_ result: InboxResult) -> some View {
        Button(
            result.unread ? "Mark as Read" : "Mark as Unread",
            systemImage: result.unread ? "envelope.open" : "envelope.badge"
        ) {
            inbox.mark(result, read: result.unread)
        }
    }

    private func contact(for result: InboxResult) -> Contact? {
        groups.first { $0.list.profile == result.profile }?.contact
    }
}

/// One result: the routine, its Bot, when it ran and how it went in a line. Unread in bold.
struct InboxRow: View {
    let result: InboxResult
    let contact: Contact?

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Circle()
                .fill(result.unread ? Theme.newLine : .clear)
                .frame(width: 8, height: 8)
                .padding(.top, 6)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(result.routineName)
                        .scaledFont(size: 14, weight: result.unread ? .semibold : .regular)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(result.delivered, format: .relative(presentation: .named))
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                }
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    if let contact {
                        AgentAvatar(contact: contact.withoutActivity, size: 14)
                            .accessibilityHidden(true)
                            .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
                        Text(contact.name).fontWeight(.medium)
                    }
                    Text(result.line).lineLimit(1)
                }
                .scaledFont(size: 12.5)
                .foregroundStyle(result.unread ? Theme.ink : Theme.secondaryInk)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel(label)
        .accessibilityHint(Text("Opens the result"))
    }

    private var label: Text {
        let when = result.delivered.formatted(.relative(presentation: .named))
        let bot = contact?.name ?? result.profile
        return result.unread
            ? Text("Unread. \(result.routineName), from \(bot), \(when). \(result.line)")
            : Text("\(result.routineName), from \(bot), \(when). \(result.line)")
    }
}

/// One result in full, and a reply that carries the run on as a chat with its Bot.
struct InboxResultView: View {
    let chat: InboxChat
    let agentName: String
    let done: () -> Void

    @State private var reply = ""
    @FocusState private var writing: Bool
    @Environment(\.gatewayOnline) private var isOnline

    var body: some View {
        RoutineForm(
            title: Text(chat.result.routineName), action: SheetAction(title: "Done", isDefault: !writing, perform: done)
        ) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("\(agentName) · \(chat.result.delivered.formatted(date: .abbreviated, time: .shortened))")
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                    content
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .defaultScrollAnchor(.bottom)
            .safeAreaInset(edge: .bottom, spacing: 0) { replyBar }
        }
        .routineSheetFrame(height: 600)
        .task(id: chat.result.id) { await chat.load() }
    }

    @ViewBuilder private var content: some View {
        switch chat.phase {
        case .loading:
            ProgressView().controlSize(.small).frame(maxWidth: .infinity).padding(.vertical, 20)
        case .failed(let message):
            VStack(alignment: .leading, spacing: 6) {
                Text(message).foregroundStyle(Theme.secondaryInk)
                Button("Try Again") { Task { await chat.load() } }
                    .buttonStyle(.clickable(.bordered))
            }
            .scaledFont(size: 13)
        case .ready:
            ForEach(chat.state.items) { item in
                ItemView(item: item, agentName: agentName)
            }
            if chat.state.isRunning {
                if chat.state.draft.isEmpty {
                    Label("\(agentName) is replying…", systemImage: "ellipsis")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                } else {
                    AgentBubble { MarkdownView(chat.state.draft) }
                }
            }
        }
    }

    private var replyBar: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let problem = chat.problem {
                Text(problem)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField("Reply", text: $reply, prompt: Text(prompt), axis: .vertical)
                    .lineLimit(1...5)
                    .textFieldStyle(.roundedBorder)
                    .textInputTint()
                    .focused($writing)
                    .disabled(!chat.canReply || !isOnline)
                    .onSubmit(send)
                Button("Send", systemImage: "arrow.up.circle.fill", action: send)
                    .labelStyle(.iconOnly)
                    .scaledFont(size: 22)
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(Theme.ink)
                    .disabled(!canSend)
                    .tip("Send")
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Theme.window)
        .overlay(alignment: .top) { Divider() }
    }

    private var prompt: String {
        if !isOnline { return String(localized: "Offline. Reply when the gateway is back.") }
        if chat.result.running { return String(localized: "Still running. Reply when it's done.") }
        return String(localized: "Reply to continue with \(agentName)")
    }

    private var canSend: Bool {
        chat.canReply && isOnline && !reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func send() {
        guard canSend else { return }
        let text = reply
        reply = ""
        Task { await chat.reply(text) }
    }
}

/// The Inbox's unread count on the Routines buttons; nothing when all is read.
struct InboxBadge: View {
    let count: Int
    /// In a row or the sidebar's capsule, not over a button's corner.
    var inline = false

    var body: some View {
        if count > 0 {
            Text(count > 99 ? "99+" : "\(count)")
                .scaledFont(size: 10, weight: .semibold)
                .monospacedDigit()
                .foregroundStyle(.white)
                .padding(.horizontal, 4)
                .zoomedFrame(minWidth: 15, minHeight: 15)
                .background(Theme.newPill, in: Capsule())
                .offset(x: inline ? 0 : 4, y: inline ? 0 : -4)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

extension View {
    /// The Inbox's unread count over a Routines button, and said with it.
    func inboxBadge(_ count: Int) -> some View {
        overlay(alignment: .topTrailing) { InboxBadge(count: count) }
            .accessibilityValue(count > 0 ? Text("\(count) unread in the Inbox") : Text(verbatim: ""))
    }
}
