import Foundation

extension AppModel {
    /// Every file, image and link in the chats and rooms this device holds, newest first. Built
    /// from what's loaded: each Bot Chat's history once attached (the offline cache's last messages
    /// until then) and each room's log. Chats this device holds only part of are named in
    /// `partial`, so the Library can say their older items aren't here.
    public func library() -> LibraryContents {
        let contacts = self.contacts.sorted { ($0.lastActive ?? .distantPast) > ($1.lastActive ?? .distantPast) }
        libraryIndex.keep(only: Set(contacts.map(\.id)))
        var dated: [LibraryItem] = []
        var undated: [LibraryItem] = []
        var partial: [Contact.ID] = []
        for contact in contacts {
            let items: [TranscriptItem]
            var profile: (MessageIndex.Author) -> String? = { _ in nil }
            var memberName: (String) -> String = { $0 }
            if let thread = threads[contact.id] {
                items = thread.state.items
                if !thread.hasFullHistory { partial.append(contact.id) }
                let own = contact.details?.profile ?? contact.id
                // Files you send land in the chat's workspace, which is the Bot's too.
                profile = { _ in own }
            } else if let room = rooms[contact.id] {
                items = room.state.items
                memberName = { [contacts] id in
                    let profile = room.state.member(id)?.profile
                    return contacts.first { $0.id == profile && $0.kind == .agent }?.name ?? room.state.name(id)
                }
                // A reply's files are in its author's profile; what you sent to a room has no one Bot's.
                profile = { author in
                    guard case .member(let id) = author else { return nil }
                    return room.state.member(id)?.profile
                }
            } else {
                if contact.kind == .agent || link.isOnline { partial.append(contact.id) }
                continue
            }
            for entry in libraryIndex.items(of: contact.id, items: items).reversed() {
                let author: MessageHit.Author
                switch entry.author {
                case .you: author = .you
                case .agent: author = .agent
                case .member(let id): author = .member(memberName(id))
                }
                let found = entry.found
                let item = LibraryItem(
                    contactID: contact.id, itemID: entry.itemID, author: author, date: entry.date,
                    kind: found.kind, title: found.title, source: found.source,
                    profile: found.kind == .link ? nil : profile(entry.author), position: entry.position)
                if item.date == nil { undated.append(item) } else { dated.append(item) }
            }
        }
        // Newest message first; one message's items in the order it names them.
        dated.sort { a, b in
            if a.date != b.date { return (a.date ?? .distantPast) > (b.date ?? .distantPast) }
            if a.contactID != b.contactID || a.itemID != b.itemID { return a.itemID > b.itemID }
            return a.position < b.position
        }
        return LibraryContents(items: dated + undated, partial: partial, isOffline: !link.isOnline)
    }
}
