import HermesKit
import SwiftUI

/// The messages you wrote while the chat couldn't reach the gateway, at the end of the chat in the
/// order they'll go. Each says whether it waits, is on its way, or wasn't sent. One that wasn't
/// has Retry, Edit and Delete under it; one still waiting has Edit and Delete in its menu.
struct OutboxBubbles: View {
    let thread: ChatThread
    /// `thread.outbox`, read once by the transcript.
    let messages: [QueuedMessage]

    var body: some View {
        VStack(alignment: .trailing, spacing: 10) {
            ForEach(messages) { message in
                OutboxBubble(message: message, thread: thread)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

private struct OutboxBubble: View {
    let message: QueuedMessage
    let thread: ChatThread

    var body: some View {
        let status = thread.status(of: message)
        VStack(alignment: .trailing, spacing: 4) {
            UserBubble(text: message.text)
                // Not sent yet: paler than what has gone.
                .opacity(isNotSent(status) ? 1 : 0.6)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("Your message: \(message.text)"))
                .accessibilityValue(Text(words(for: status)))
            statusLine(status)
        }
        .contextMenu {
            if thread.canChange(message) {
                if isNotSent(status) {
                    Button("Retry", systemImage: "arrow.clockwise") { thread.retry(message) }
                } else if thread.canRetry(message) {
                    Button("Send", systemImage: "arrow.up") { thread.retry(message) }
                }
                Button("Edit", systemImage: "pencil") { thread.editUnsent(message) }
                Button("Delete", systemImage: "trash", role: .destructive) { thread.deleteUnsent(message) }
            }
        }
        .accessibilityElement(children: .contain)
        .transition(.settle)
    }

    @ViewBuilder private func statusLine(_ status: OutboxStatus?) -> some View {
        if case .notSent(let reason) = status {
            VStack(alignment: .trailing, spacing: 3) {
                HStack(spacing: 4) {
                    Image(systemName: "exclamationmark.circle.fill")
                        .foregroundStyle(Theme.danger)
                        .accessibilityHidden(true)
                    Text("Not sent")
                        .foregroundStyle(Theme.danger)
                        .fontWeight(.semibold)
                    Text(reason)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                }
                .scaledFont(size: 12)
                .multilineTextAlignment(.trailing)
                .accessibilityElement(children: .combine)
                HStack(spacing: 14) {
                    action("Retry", hint: "Sends it again, before the messages after it") { thread.retry(message) }
                    action("Edit", hint: "Takes it out and puts it in the message box") { thread.editUnsent(message) }
                    action("Delete", hint: "Deletes it without sending") { thread.deleteUnsent(message) }
                }
            }
        } else if status == .heldByStop {
            VStack(alignment: .trailing, spacing: 3) {
                HStack(spacing: 4) {
                    Image(systemName: "pause.circle")
                    Text(words(for: status))
                }
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
                if thread.canRetry(message) {
                    action("Send", hint: "Sends the waiting messages now, in order") { thread.retry(message) }
                }
            }
        } else {
            HStack(spacing: 4) {
                if status == .sending {
                    ProgressView().controlSize(.mini)
                } else {
                    Image(systemName: "clock")
                }
                Text(words(for: status))
            }
            .scaledFont(size: 12)
            .foregroundStyle(Theme.secondaryInk)
            .accessibilityHidden(true)
        }
    }

    private func isNotSent(_ status: OutboxStatus?) -> Bool {
        if case .notSent = status { return true }
        return false
    }

    private func words(for status: OutboxStatus?) -> String {
        switch status {
        case .waitingForGateway: String(localized: "Waiting to send. It goes once you're connected.")
        case .waitingBehind: String(localized: "Waiting for the message above to send")
        case .waitingForReply: String(localized: "Sends when the reply ends")
        case .heldByStop: String(localized: "Held because you stopped the reply. It goes with your next message.")
        case .sending, nil: String(localized: "Sending…")
        case .notSent(let reason): String(localized: "Not sent. \(reason)")
        }
    }

    private func action(_ title: LocalizedStringKey, hint: LocalizedStringKey, perform: @escaping () -> Void)
        -> some View
    {
        Button(title, action: perform)
            .buttonStyle(.clickable(.borderless))
            .scaledFont(size: 12, weight: .semibold)
            .foregroundStyle(Theme.ink)
            .accessibilityHint(Text(hint))
    }
}
