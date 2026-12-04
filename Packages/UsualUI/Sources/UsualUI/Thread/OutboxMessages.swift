import HermesKit
import SwiftUI

/// What the list of waiting messages says. Apart from the view so it can be tested.
enum OutboxLine {
    /// When it was written: the time today, with the day once it's older, so a message that has
    /// waited a long while says so.
    static func written(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        let time =
            calendar.isDate(date, inSameDayAs: now)
            ? date.formatted(date: .omitted, time: .shortened) : date.formatted(date: .abbreviated, time: .shortened)
        return String(localized: "Written \(time)")
    }

    /// What it says above the list. A message that wasn't sent holds up the ones behind it.
    static func heading(for messages: [OutboxMessage], canSend: Bool) -> String {
        if messages.contains(where: \.blocksTheRest) {
            return String(localized: "Not sent. The messages after it wait until you decide.")
        }
        return canSend
            ? String(localized: "Sending these, in the order you wrote them.")
            : String(localized: "Waiting for a connection. Each is sent, in order, when you're back online.")
    }

    /// The line under a message that isn't simply waiting.
    static func status(of message: OutboxMessage) -> String? {
        switch message.status {
        case .waiting: nil
        case .sending: String(localized: "Sending…")
        case .rejected(let reason): String(localized: "Not sent: \(reason)")
        case .unsure:
            String(localized: "The connection dropped as it went, so it may have been sent. Check the chat first.")
        }
    }
}

/// The messages written while the gateway couldn't be reached, above the message box in the order
/// they'll go. Each can be taken back into the box or removed; one that wasn't sent can be tried
/// again. Looks like the queue of messages waiting for a reply to end (`QueuedMessages`).
struct OutboxMessages: View {
    let messages: [OutboxMessage]
    /// Connected, so trying again can work.
    let canSend: Bool
    let edit: (OutboxMessage) -> Void
    let remove: (OutboxMessage) -> Void
    let retry: (OutboxMessage) -> Void
    /// About four rows before the list scrolls, as the queue does.
    @ScaledSize(relativeTo: .body) private var listHeight: CGFloat = 136

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(OutboxLine.heading(for: messages, canSend: canSend))
                .scaledFont(size: 12, weight: .semibold)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            ScrollView {
                VStack(spacing: 2) {
                    ForEach(messages) { message in row(message) }
                }
            }
            .thinScroller()
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: min(listHeight, 260))
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.leading, 14)
        .padding(.trailing, 6)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Messages waiting to be sent"))
    }

    private func row(_ message: OutboxMessage) -> some View {
        HStack(spacing: 2) {
            VStack(alignment: .leading, spacing: 2) {
                Text(message.text)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2, accessibility: 4)
                    .truncationMode(.tail)
                Text(OutboxLine.written(message.written))
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                if let status = OutboxLine.status(of: message) {
                    Text(status)
                        .scaledFont(size: 12)
                        .foregroundStyle(message.blocksTheRest ? Theme.danger : Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                Text(
                    "Waiting message: \(message.text). \(OutboxLine.written(message.written)). \(OutboxLine.status(of: message) ?? "")"
                ))
            if message.blocksTheRest {
                QueueRowButton(
                    systemImage: "arrow.clockwise", label: "Try Again",
                    hint: "Sends it, then the messages after it", action: { retry(message) }
                )
                .disabled(!canSend)
            }
            QueueRowButton(
                systemImage: "pencil", label: "Edit", hint: "Takes it out of the list and puts it in the message box",
                action: { edit(message) })
            QueueRowButton(
                systemImage: "xmark", label: "Remove", hint: "Takes it out of the list without sending it",
                action: { remove(message) })
        }
    }
}
