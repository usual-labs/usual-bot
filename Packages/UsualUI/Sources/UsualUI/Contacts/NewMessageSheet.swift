import HermesKit
import SwiftUI

/// Who to write to, from the app icon's New Message or a `usualbot://new` link, on iPhone: the
/// sidebar's Bots and rooms in its order. Choosing one opens its chat. (The Mac shows the ⌥Space
/// panel instead.)
struct NewMessageSheet: View {
    let contacts: [Contact]
    /// Hidden Bots, which still show in their rooms' pictures.
    let hiddenBots: [Contact]
    let pick: (Contact) -> Void
    let close: () -> Void

    var body: some View {
        SheetForm(title: Text("New Message"), cancel: close) {
            Form {
                Section {
                    if contacts.isEmpty {
                        Text("No Bots yet. Make one, then write to it here.")
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    ForEach(contacts) { contact in
                        Button {
                            pick(contact)
                        } label: {
                            HStack(spacing: 12) {
                                Group {
                                    switch contact.kind {
                                    case .agent: AgentAvatar(contact: contact, size: 32)
                                    case .room: RoomAvatar(members: members(of: contact), size: 32)
                                    }
                                }
                                .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(contact.name).lineLimit(1)
                                    if contact.kind != .agent {
                                        Text("Room").font(.caption).foregroundStyle(Theme.secondaryInk)
                                    }
                                }
                                Spacer(minLength: 8)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.clickable)
                        .foregroundStyle(Theme.ink)
                        .accessibilityElement(children: .combine)
                        .accessibilityHint(Text("Opens the chat"))
                    }
                } footer: {
                    Text("Choose a Bot or room to open its chat.")
                }
            }
        }
    }

    private func members(of contact: Contact) -> [Contact] {
        let byID = Dictionary((contacts + hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return ContactList.members(of: contact, in: byID)
    }
}
