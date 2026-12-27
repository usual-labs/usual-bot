import AppIntents
import Foundation

/// Where what you chose lives: every gateway has a `default` profile, so a Bot's ID alone would send
/// a Shortcut made on one gateway to another's Bot after a switch. IDs are `<gateway>|<id>`, as the
/// Mac app's are.
struct Place: Sendable {
    let gateway: String?
    var name: String?

    init(_ roster: Roster) {
        gateway = roster.gateway
        name = roster.gatewayName
    }

    init(gateway: String?) {
        self.gateway = gateway
    }

    func id(_ local: String) -> String { gateway.map { $0 + "|" + local } ?? local }

    /// The gateway and the ID within it. An ID without a gateway is taken as the one in use.
    static func split(_ id: String) -> (gateway: String?, local: String) {
        guard let bar = id.firstIndex(of: "|") else { return (nil, id) }
        return (String(id[..<bar]), String(id[id.index(after: bar)...]))
    }

    /// " on Work", when there are two gateways to tell apart, for confirmations.
    var suffix: String { name.map { String(localized: " on \($0)") } ?? "" }
}

/// The Bots and rooms the app last left, and the gateway they're on.
private func roster() throws -> (Roster, Place) {
    guard SharedFolder.url != nil else { throw SharedFolder.Unavailable() }
    guard let roster = Roster.read() else {
        throw ShortcutFailure(String(localized: "Open Usual Bot Desktop once, then try again."))
    }
    guard roster.signedIn else {
        throw ShortcutFailure(
            String(localized: "Usual Bot Desktop isn’t signed in. Open it and sign in, then try again."))
    }
    return (roster, Place(roster))
}

/// A Bot or a room, as Siri and Shortcuts name it.
struct ChatEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chat"
    static let defaultQuery = ChatQuery()

    let id: String
    let chat: String
    let name: String
    let isRoom: Bool
    let place: Place

    init(_ chat: Roster.Chat, in place: Place) {
        id = place.id(chat.id)
        self.chat = chat.id
        name = chat.name
        isRoom = chat.isRoom
        self.place = place
    }

    /// Chosen on a gateway that isn't in use, or gone: the app refuses it, saying why.
    init(elsewhere id: String) {
        let (gateway, local) = Place.split(id)
        self.id = id
        chat = local
        name = local
        isRoom = local.hasPrefix("room:")
        place = Place(gateway: gateway)
    }

    var displayRepresentation: DisplayRepresentation {
        let kind = isRoom ? String(localized: "Room") : String(localized: "Bot")
        return DisplayRepresentation(title: "\(name)", subtitle: "\(kind + place.suffix)")
    }
}

struct ChatQuery: EntityStringQuery {
    func entities(for identifiers: [ChatEntity.ID]) async throws -> [ChatEntity] {
        let (roster, place) = try roster()
        return identifiers.map { id in
            let (gateway, local) = Place.split(id)
            guard gateway == nil || gateway == place.gateway, let chat = roster.chats.first(where: { $0.id == local })
            else { return ChatEntity(elsewhere: id) }
            return ChatEntity(chat, in: place)
        }
    }

    func suggestedEntities() async throws -> [ChatEntity] {
        let (roster, place) = try roster()
        return roster.chats.map { ChatEntity($0, in: place) }
    }

    func entities(matching string: String) async throws -> [ChatEntity] {
        try await suggestedEntities().filter { $0.name.localizedStandardContains(string) }
    }
}

/// A Bot, for what only a Bot does: answer one question, or take a voice chat. Rooms aren't offered.
struct BotEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
    static let defaultQuery = BotQuery()

    let id: String
    let chat: String
    let name: String
    let place: Place

    init(_ chat: ChatEntity) {
        id = chat.id
        self.chat = chat.chat
        name = chat.name
        place = chat.place
    }

    var displayRepresentation: DisplayRepresentation {
        place.name.map { DisplayRepresentation(title: "\(name)", subtitle: "\($0)") }
            ?? DisplayRepresentation(title: "\(name)")
    }
}

struct BotQuery: EntityStringQuery {
    func entities(for identifiers: [BotEntity.ID]) async throws -> [BotEntity] {
        try await ChatQuery().entities(for: identifiers).map(BotEntity.init)
    }

    func suggestedEntities() async throws -> [BotEntity] {
        try await ChatQuery().suggestedEntities().filter { !$0.isRoom }.map(BotEntity.init)
    }

    func entities(matching string: String) async throws -> [BotEntity] {
        try await suggestedEntities().filter { $0.name.localizedStandardContains(string) }
    }
}

/// One of a Bot's routines. Listing them has the app read every Bot's from the gateway.
struct RoutineEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Routine"
    static let defaultQuery = RoutineQuery()

    /// `<gateway>|<bot>/<routine>`: a routine's own ID is only unique within its Bot.
    let id: String
    let name: String
    let bot: String
    let botName: String
    let routine: String
    let place: Place

    init(_ routine: Asks.Routine, in place: Place) {
        id = place.id(routine.bot + "/" + routine.id)
        name = routine.name
        bot = routine.bot
        botName = routine.botName
        self.routine = routine.id
        self.place = place
    }

    init(elsewhere id: String) {
        let (gateway, local) = Place.split(id)
        let slash = local.firstIndex(of: "/") ?? local.endIndex
        self.id = id
        bot = String(local[..<slash])
        botName = bot
        routine = slash < local.endIndex ? String(local[local.index(after: slash)...]) : ""
        name = routine
        place = Place(gateway: gateway)
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(botName + place.suffix)")
    }
}

struct RoutineQuery: EntityStringQuery {
    func entities(for identifiers: [RoutineEntity.ID]) async throws -> [RoutineEntity] {
        let (_, place) = try roster()
        // Another gateway's routines can't be listed: the app refuses those, naming it.
        let isHere = { (id: String) in Place.split(id).gateway.map { $0 == place.gateway } ?? true }
        guard identifiers.contains(where: isHere) else { return identifiers.map(RoutineEntity.init(elsewhere:)) }
        let routines = try await suggestedEntities()
        return identifiers.map { id in
            let local = Place.split(id).local
            guard isHere(id), let routine = routines.first(where: { Place.split($0.id).local == local })
            else { return RoutineEntity(elsewhere: id) }
            return routine
        }
    }

    func suggestedEntities() async throws -> [RoutineEntity] {
        let (_, place) = try roster()
        return try await (Asks.ask(.routines).routines ?? []).map { RoutineEntity($0, in: place) }
    }

    func entities(matching string: String) async throws -> [RoutineEntity] {
        try await suggestedEntities().filter {
            $0.name.localizedStandardContains(string) || $0.botName.localizedStandardContains(string)
        }
    }
}
