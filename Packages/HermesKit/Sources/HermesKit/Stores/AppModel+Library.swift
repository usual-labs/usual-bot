import Foundation

extension AppModel {
    /// Every file, image and link in the chats and rooms this device holds, newest first. Built
    /// from what's loaded: each Bot Chat's history once attached (the offline cache's last messages
    /// until then) and each room's log and files. Chats this device holds only part of are named in
    /// `partial`, so the Library can say their older items aren't here. Each chat is read again
    /// only from where it grew (`LibraryIndex`); follow `libraryRevision` to know when to call this.
    public func library() -> LibraryContents {
        let contacts = self.contacts.sorted { ($0.lastActive ?? .distantPast) > ($1.lastActive ?? .distantPast) }
        libraryIndex.keep(only: Set(contacts.map(\.id)))
        var found: [LibraryItem] = []
        var partial: [Contact.ID] = []
        for contact in contacts {
            guard let held = libraryItems(of: contact) else {
                if contact.kind == .agent || link.isOnline { partial.append(contact.id) }
                continue
            }
            found += held.items
            if held.partial { partial.append(contact.id) }
        }
        // Newest message first, those without a time last (chats in order of last activity); one
        // message's items in the order it names them.
        let order = Dictionary(contacts.enumerated().map { ($1.id, $0) }, uniquingKeysWith: { first, _ in first })
        found.sort { a, b in
            if a.date != b.date { return (a.date ?? .distantPast) > (b.date ?? .distantPast) }
            if a.contactID != b.contactID { return order[a.contactID, default: 0] < order[b.contactID, default: 0] }
            if a.itemID != b.itemID { return a.itemID > b.itemID }
            return a.position < b.position
        }
        return LibraryContents(items: found, partial: partial, isOffline: !link.isOnline)
    }

    /// The pictures in one chat or room, yours and its Bots', oldest first: the Library's images
    /// there, for the picture viewer to step through. Only what this device holds.
    public func pictures(in id: Contact.ID) -> [LibraryItem] {
        guard let contact = contacts.first(where: { $0.id == id }), let held = libraryItems(of: contact) else {
            return []
        }
        let items: [TranscriptItem] = threads[id]?.state.items ?? rooms[id]?.state.items ?? []
        let order = Dictionary(items.enumerated().map { ($1.id, $0) }, uniquingKeysWith: { first, _ in first })
        // A room file this gateway can't send back (no `groups.attachment.download`) can't be shown.
        let opensRoomFiles = rooms[id]?.opensFiles ?? false
        return held.items.filter { $0.kind == .image && ($0.roomFile == nil || opensRoomFiles) }.sorted { a, b in
            let (left, right) = (order[a.itemID] ?? .max, order[b.itemID] ?? .max)
            return left != right ? left < right : a.position < b.position
        }
    }

    /// `contact`'s items in transcript order, and whether this device holds only part of its chat;
    /// `nil` when nothing of it is loaded.
    private func libraryItems(of contact: Contact) -> (items: [LibraryItem], partial: Bool)? {
        let items: [TranscriptItem]
        var partial = false
        var found: [LibraryItem] = []
        var profile: (MessageIndex.Author) -> String? = { _ in nil }
        var memberName: (String) -> String = { $0 }
        if let thread = threads[contact.id] {
            items = thread.state.items
            partial = !thread.hasFullHistory
            let own = contact.details?.profile ?? contact.id
            // Files you send land in the chat's workspace, which is the Bot's too.
            profile = { _ in own }
        } else if let room = rooms[contact.id] {
            items = room.state.items
            memberName = { [contacts = self.contacts] id in
                let profile = room.state.member(id)?.profile
                return contacts.first { $0.id == profile && $0.kind == .agent }?.name ?? room.state.name(id)
            }
            // A reply's files are in its author's profile; what you sent to a room has no one Bot's.
            profile = { author in
                guard case .member(let id) = author else { return nil }
                return room.state.member(id)?.profile
            }
            found += roomFiles(in: room, contact: contact, memberName: memberName)
        } else {
            return nil
        }
        for entry in libraryIndex.items(of: contact.id, items: items) {
            let author: MessageHit.Author
            switch entry.author {
            case .you: author = .you
            case .agent: author = .agent
            case .member(let id): author = .member(memberName(id))
            }
            let thing = entry.found
            found.append(
                LibraryItem(
                    contactID: contact.id, itemID: entry.itemID, author: author, date: entry.date,
                    kind: thing.kind, title: thing.title, source: thing.source,
                    profile: thing.kind == .link ? nil : profile(entry.author), position: entry.position))
        }
        return (found, partial)
    }

    /// A number that changes whenever `library()` would: each chat's and room's size and ends, its
    /// room files, and whether it's loaded whole. Reading it touches no message, so the Library can
    /// follow it from `body` and rebuild only when it moves.
    public func libraryRevision() -> Int {
        var hasher = Hasher()
        hasher.combine(link.isOnline)
        for contact in contacts {
            hasher.combine(contact.id)
            hasher.combine(contact.name)
            if let thread = threads[contact.id] {
                let items = thread.state.items
                hasher.combine(items.count)
                hasher.combine(items.first?.id)
                hasher.combine(items.last?.id)
                hasher.combine(thread.hasFullHistory)
            } else if let room = rooms[contact.id] {
                let items = room.state.items
                hasher.combine(items.count)
                hasher.combine(items.first?.id)
                hasher.combine(items.last?.id)
                hasher.combine(room.state.files.count)
            }
        }
        return hasher.finalize()
    }

    /// A room file's bytes, from the room that keeps it (`groups.attachment.download`).
    public func libraryData(_ item: LibraryItem) async throws -> Data {
        guard let file = item.roomFile, let room = rooms[item.contactID] else { throw GatewayError.invalidResponse }
        guard room.opensFiles else { throw RoomFilesUnavailable() }
        return try await room.data(of: file)
    }

    /// The files sent with a room's messages, yours and its members'.
    private func roomFiles(
        in room: RoomThread, contact: Contact, memberName: (String) -> String
    ) -> [LibraryItem] {
        let files = room.state.files
        guard !files.isEmpty else { return [] }
        return room.state.items.flatMap { item -> [LibraryItem] in
            guard let sent = files[item.id] else { return [] }
            let author: MessageHit.Author
            switch item.content {
            case .member(let id, _): author = .member(memberName(id))
            default: author = .you
            }
            return sent.enumerated().map { index, file in
                LibraryItem(
                    contactID: contact.id, itemID: item.id, author: author, date: item.date,
                    kind: file.kind == .image ? .image : .file, title: file.name, source: .gateway(file.name),
                    profile: nil, roomFile: file,
                    // After whatever the message's words name, so the two never share an ID.
                    position: Self.roomFilePosition + index)
            }
        }
    }

    private static let roomFilePosition = 1_000
}

/// The room's own file tile says the same.
struct RoomFilesUnavailable: LocalizedError {
    var errorDescription: String? { String(localized: "This gateway can't send files back.") }
}
