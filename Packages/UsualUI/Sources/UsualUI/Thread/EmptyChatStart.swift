import HermesKit
import SwiftUI

/// A Bot's chat with nothing in it yet: its picture, name and role, and three things to try for
/// that role (`BotStarter.suggestions`), fixed text rather than a model's welcome, which would cost
/// a call. Tapping one sends it. It sits in the transcript, not with the bars over the message box,
/// and goes once anything is in the chat. Rooms keep their own line: their Bots have different roles.
struct EmptyChatStart: View {
    let agentName: String
    let send: (String) -> Void
    @Environment(\.chatContact) private var contact

    var body: some View {
        if let contact {
            VStack(alignment: .leading, spacing: 28) {
                VStack(spacing: 8) {
                    AgentAvatar(contact: contact, size: 74, showsStatus: false)
                    Text(contact.name)
                        .scaledFont(size: 19, weight: .semibold)
                    if let role = contact.details?.description?.trimmingCharacters(in: .whitespacesAndNewlines),
                        !role.isEmpty
                    {
                        Text(role)
                            .scaledFont(size: 14)
                            .foregroundStyle(Theme.secondaryInk)
                            .multilineTextAlignment(.center)
                            .lineLimit(3)
                    }
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .combine)
                VStack(alignment: .leading, spacing: 7) {
                    Text("Try one")
                        .scaledFont(size: 13, weight: .medium)
                        .foregroundStyle(Theme.secondaryInk)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.leading, 4)
                    ForEach(BotStarter.suggestions(for: contact.details?.description), id: \.self) { suggestion in
                        Button(suggestion) { send(suggestion) }
                            .buttonStyle(StarterChipStyle(isOn: false))
                            .accessibilityHint(Text("Sends it to \(contact.name)"))
                    }
                }
            }
            .padding(.top, 40)
            .frame(maxWidth: .infinity)
        } else {
            NoticeLine(text: String(localized: "Say hello to \(agentName)."))
                .padding(.top, 40)
        }
    }
}
