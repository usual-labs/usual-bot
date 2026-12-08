import Foundation

extension AppModel {
    /// Lists the gateway's rooms and catches up any that have new events. Returns `nil` when the
    /// gateway couldn't list them, or a room was edited while it did, so the sidebar keeps the
    /// rooms it has.
    func refreshRooms(on channel: JSONRPCChannel) async -> [Contact]? {
        let edits = roomEdits
        guard let result = try? await channel.call("groups.list", params: ["limit": 200]),
            case .array(let rows) = result["rooms"], edits == roomEdits
        else { return nil }
        let summaries = rows.compactMap(RoomSummary.init)
        let calls = summaries.isEmpty ? nil : await readRoomCalls(on: channel)
        guard edits == roomEdits else { return nil }
        var listed: [Contact.ID: RoomThread] = [:]
        for summary in summaries {
            let room = roomThread(for: summary)
            calls?.apply(to: room)
            listed[RoomSummary.contactID(summary.id)] = room
            // A room asking for approval writes no event, so one at work is read until it's done.
            if summary.latestSeq > room.cursor || room.phase != .ready || room.activity != .idle {
                Task { await room.sync() }
            }
        }
        // A room deleted elsewhere takes its draft with it.
        for room in contacts where room.kind != .agent && listed[room.id] == nil { drafts.forget(room.id) }
        rooms = listed
        return summaries.map(Contact.init(room:))
    }

    /// The room calls the gateway takes, read once per link. A gateway without the call gets none
    /// of the calls that need it: files and changing members stay hidden. One that fails to answer
    /// is asked again at the next read, and its rooms keep what they had.
    private func readRoomCalls(on channel: JSONRPCChannel) async -> RoomCalls? {
        if let known = roomCalls, known.link === channel { return known }
        let calls: RoomCalls
        do {
            let result = try await channel.call("groups.capabilities", params: [:])
            calls = RoomCalls(link: channel, result: result)
        } catch GatewayError.rpc(let code, _) where code == -32601 {
            calls = RoomCalls(link: channel, result: [:])
        } catch {
            // `runtime_draining` while Hermes restarts, a timeout: not an answer.
            return nil
        }
        roomCalls = calls
        return calls
    }

    /// `groups.changed`: rooms moved on the gateway. The rooms it names read again now; one it names
    /// that isn't listed yet, or a change it doesn't place (no `room_ids`), brings the room list's
    /// read forward too.
    func roomsChanged(_ payload: JSONValue) {
        guard case .array(let named) = payload["room_ids"] else {
            for (id, room) in rooms where isShown(id) || room.activity != .idle { Task { await room.sync() } }
            readRosterSoon()
            return
        }
        var unknown = false
        for roomID in named.compactMap(\.stringValue) {
            if let room = rooms[RoomSummary.contactID(roomID)] {
                Task { await room.sync() }
            } else {
                unknown = true
            }
        }
        if unknown { readRosterSoon() }
    }

    /// Changes which of this gateway's Bots are in a room. The room keeps its messages.
    public func updateRoomMembers(_ contact: Contact, to agents: [Contact]) async throws {
        guard let room = rooms[contact.id] else { return }
        let profiles = agents.map { $0.details?.profile ?? $0.id }
        guard profiles != room.memberProfiles else { return }
        // The Bots Change Members listed; a member not among them stays in the room.
        let offered = Set(
            (contacts + hiddenBots).filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id }
                .filter(room.offers))
        if isDemo {
            room.updateSampleMembers(to: profiles, offered: offered)
        } else {
            guard let channel else { throw GatewayError.disconnected }
            try await room.updateMembers(to: profiles, offered: offered, on: channel)
        }
        roomEdits += 1
        if let index = contacts.firstIndex(where: { $0.id == contact.id }) {
            contacts[index].kind = .room(memberIDs: room.memberProfiles)
        }
        nameRoomMembers()
    }

    /// Gives every room the sidebar's names for its Bots, hidden ones included, so a member reads
    /// the same in the room's notices, preview and alerts as on its messages. Run as the Bots or
    /// the rooms change.
    func nameRoomMembers() {
        guard !rooms.isEmpty else { return }
        let names = Dictionary(
            (contacts + hiddenBots).filter { $0.kind == .agent }.map { ($0.details?.profile ?? $0.id, $0.name) },
            uniquingKeysWith: { first, _ in first })
        for room in rooms.values { room.useNames(names) }
    }

    /// The room behind `summary`, kept across refreshes so its transcript stays loaded.
    private func roomThread(for summary: RoomSummary) -> RoomThread {
        let id = RoomSummary.contactID(summary.id)
        let room = rooms[id] ?? makeRoom(summary, id: id)
        room.update(summary)
        room.isVisible = isShown(id)
        return room
    }

    private func makeRoom(_ summary: RoomSummary, id: Contact.ID) -> RoomThread {
        let room = RoomThread(summary: summary, channel: { [weak self] in self?.channel })
        if let roomCalls, roomCalls.link === channel { roomCalls.apply(to: room) }
        wireAlerts(of: room, id: id)
        return room
    }

    /// Creates a room with `agents`, two to six of this gateway's agents, and lists it at once.
    /// `lead` picks who answers a message without an @mention, when `routing` is `.lead`. Returns
    /// the room's contact ID, to open it.
    public func createRoom(
        named name: String, agents: [Contact], routing: RoomRouting = .everyone, lead: Contact? = nil
    ) async throws -> Contact.ID {
        let profiles = agents.map { $0.details?.profile ?? $0.id }
        // A new room seats each Bot under its profile name, so that's the lead's member ID.
        let settings = RoomSettings(routing: routing, leadID: lead.map { $0.details?.profile ?? $0.id })
        if isDemo {
            #if DEBUG
                return addDemoRoom(named: name, profiles: profiles, settings: settings)
            #endif
        }
        guard let channel else { throw GatewayError.disconnected }
        let summary = try await RoomThread.create(named: name, profiles: profiles, on: channel)
        let contact = Contact(room: summary)
        let room = roomThread(for: summary)
        rooms[contact.id] = room
        contacts.removeAll { $0.id == contact.id }
        contacts.append(contact)
        if settings.routing != .everyone {
            // The room exists by now, so a refusal is said in it rather than failing the sheet.
            do {
                try await RoomThread.setRouting(settings, roomID: summary.id, on: channel)
            } catch {
                room.addNotice(
                    String(
                        localized:
                            "The room was made, but everyone answers in it for now: who answers wasn't saved. \(Self.describe(error))"
                    ))
            }
        }
        Task { await room.sync() }
        return contact.id
    }

    /// The ways of choosing who answers that a new room can start with; empty where the gateway's
    /// Hermes has none. A room already read says exactly. Without one, `groups.capabilities` lists
    /// the calls: `groups.context` sets the routing, and `auto` came with `groups.continue`.
    public func newRoomRouting() async -> [RoomRouting] {
        if isDemo { return RoomRouting.allCases }
        if let known = rooms.values.first(where: { $0.settings != nil })?.routingModes {
            // The room's own choice is listed even where the gateway no longer takes it.
            return known.isEmpty ? [] : RoomRouting.allCases.filter(known.contains)
        }
        guard let channel, let result = try? await channel.call("groups.capabilities", params: [:]),
            case .array(let listed) = result["methods"], listed.contains("groups.context")
        else { return [] }
        return listed.contains("groups.continue") ? RoomRouting.allCases : [.everyone, .lead]
    }

    /// Why a room can't be changed right now, such as being offline; `nil` when it can.
    public var roomEditingUnavailable: String? {
        if isDemo { return nil }
        switch link {
        case .online: return nil
        case .connecting: return String(localized: "Connecting to the gateway. Try again in a moment.")
        case .offline:
            return String(localized: "You're offline. Rooms can be changed once the gateway is back.")
        }
    }

    /// Saves a room's purpose, notes and who answers, for everyone in it.
    public func saveRoomSettings(_ contact: Contact, _ settings: RoomSettings) async throws {
        guard let room = rooms[contact.id], settings != room.settings else { return }
        if isDemo {
            room.adopt(settings)
            return
        }
        guard let channel else { throw GatewayError.disconnected }
        try await room.save(settings, on: channel)
        Task { await room.sync() }
    }

    /// Renames a room for everyone in it.
    public func renameRoom(_ contact: Contact, to name: String) async throws {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let room = rooms[contact.id], !name.isEmpty, name != contact.name else { return }
        if !isDemo {
            guard let channel else { throw GatewayError.disconnected }
            try await room.rename(to: name, on: channel)
        }
        roomEdits += 1
        room.adoptName(name)
        if let index = contacts.firstIndex(where: { $0.id == contact.id }) { contacts[index].name = name }
        Task { await room.sync() }
    }

    /// Stops a room and deletes it and its messages for good. Its agents and their chats stay.
    public func deleteRoom(_ contact: Contact) async throws {
        guard let room = rooms[contact.id] else { return }
        if !isDemo {
            guard let channel else { throw GatewayError.disconnected }
            try await room.disband(on: channel)
        }
        roomEdits += 1
        rooms[contact.id] = nil
        drafts.forget(contact.id)
        contacts.removeAll { $0.id == contact.id }
        sections.move(contact, to: nil)
        sections.setPinned(false, contact)
    }

    #if DEBUG
        /// The demo has no gateway: a new room starts empty, and its members don't answer.
        private func addDemoRoom(named name: String, profiles: [String], settings: RoomSettings) -> Contact.ID {
            let members: [JSONValue] = profiles.map {
                ["member_id": .string($0), "profile": .string($0), "handle": .string($0)]
            }
            let summary = RoomSummary([
                "room_id": .string("demo-\(UUID().uuidString.prefix(8).lowercased())"), "name": .string(name),
                "members": .array(members), "updated_at": .number(Date.now.timeIntervalSince1970),
            ])!
            let contact = Contact(room: summary)
            rooms[contact.id] = RoomThread.sample(summary, events: [], settings: settings)
            contacts.append(contact)
            return contact.id
        }
    #endif
}

/// What `groups.capabilities` said, for the link it was read on. The link is held weakly and
/// compared by identity: after a reconnect or a switch of gateway, a new channel may reuse the old
/// one's address, which an `ObjectIdentifier` would take for the same link.
struct RoomCalls {
    weak var link: JSONRPCChannel?
    /// The room calls the gateway takes.
    let methods: Set<String>
    /// The Bots it would seat; `nil` where it didn't say.
    let seatable: Set<String>?

    init(link: JSONRPCChannel, result: JSONValue) {
        self.link = link
        if case .array(let listed) = result["methods"] {
            methods = Set(listed.compactMap(\.stringValue))
        } else {
            methods = []
        }
        if case .array(let listed) = result["seatable_profiles"] {
            seatable = Set(listed.compactMap(\.stringValue))
        } else {
            seatable = nil
        }
    }

    @MainActor func apply(to room: RoomThread) {
        if room.methods != methods { room.methods = methods }
        if room.seatable != seatable { room.seatable = seatable }
    }
}
