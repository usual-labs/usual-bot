import AppIntents
import Foundation
import HermesKit

/// Where an entity lives: every gateway has a `default` profile, so a Bot's ID alone would send a
/// Shortcut made on one gateway to another's Bot after a switch. IDs are `<gateway>|<id>`.
struct ShortcutPlace: Sendable {
    let gatewayID: String?
    let gatewayName: String?

    @MainActor init(_ model: AppModel) {
        gatewayID = model.shortcutGatewayID
        gatewayName = model.shortcutGatewayName
    }

    init(gatewayID: String?) {
        self.gatewayID = gatewayID
        gatewayName = nil
    }

    func id(_ local: String) -> String {
        gatewayID.map { $0 + "|" + local } ?? local
    }

    /// The gateway and the ID within it. An ID without a gateway is taken as the one in use.
    static func split(_ id: String) -> (gatewayID: String?, local: String) {
        guard let bar = id.firstIndex(of: "|") else { return (nil, id) }
        return (String(id[..<bar]), String(id[id.index(after: bar)...]))
    }

    /// " on Work", when there are two gateways to tell apart, for confirmations.
    var suffix: String {
        gatewayName.map { String(localized: " on \($0)") } ?? ""
    }
}

/// A Bot or a room, as Siri and Shortcuts name it: the sidebar's, on the gateway in use.
struct ChatEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chat"
    static let defaultQuery = ChatQuery()

    let id: String
    let contactID: Contact.ID
    let name: String
    let isRoom: Bool
    let place: ShortcutPlace

    init(_ contact: Contact, in place: ShortcutPlace) {
        id = place.id(contact.id)
        contactID = contact.id
        name = contact.name
        if case .room = contact.kind { isRoom = true } else { isRoom = false }
        self.place = place
    }

    /// Chosen on a gateway that isn't in use: the intent refuses it, naming that gateway.
    init(elsewhere id: String) {
        let (gateway, local) = ShortcutPlace.split(id)
        self.id = id
        contactID = local
        name = local
        isRoom = local.hasPrefix("room:")
        place = ShortcutPlace(gatewayID: gateway)
    }

    var displayRepresentation: DisplayRepresentation {
        let kind: String = isRoom ? String(localized: "Room") : String(localized: "Bot")
        return DisplayRepresentation(title: "\(name)", subtitle: "\(kind + place.suffix)")
    }
}

struct ChatQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [ChatEntity.ID]) async throws -> [ChatEntity] {
        let (chats, place) = try await ShortcutHost.chatsAndPlace()
        return identifiers.map { id in
            let (gateway, local) = ShortcutPlace.split(id)
            guard gateway == nil || gateway == place.gatewayID, let chat = chats.first(where: { $0.id == local })
            else { return ChatEntity(elsewhere: id) }
            return ChatEntity(chat, in: place)
        }
    }

    @MainActor func suggestedEntities() async throws -> [ChatEntity] {
        let (chats, place) = try await ShortcutHost.chatsAndPlace()
        return chats.map { ChatEntity($0, in: place) }
    }

    @MainActor func entities(matching string: String) async throws -> [ChatEntity] {
        try await suggestedEntities().filter { $0.name.localizedStandardContains(string) }
    }
}

/// A Bot, for what only a Bot does: answer one question, or take a voice chat. Rooms aren't offered.
struct BotEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
    static let defaultQuery = BotQuery()

    let id: String
    let contactID: Contact.ID
    let name: String
    let place: ShortcutPlace

    init(_ contact: Contact, in place: ShortcutPlace) {
        id = place.id(contact.id)
        contactID = contact.id
        name = contact.name
        self.place = place
    }

    init(elsewhere id: String) {
        let (gateway, local) = ShortcutPlace.split(id)
        self.id = id
        contactID = local
        name = local
        place = ShortcutPlace(gatewayID: gateway)
    }

    var displayRepresentation: DisplayRepresentation {
        place.gatewayName.map { DisplayRepresentation(title: "\(name)", subtitle: "\($0)") }
            ?? DisplayRepresentation(title: "\(name)")
    }
}

struct BotQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [BotEntity.ID]) async throws -> [BotEntity] {
        let (chats, place) = try await ShortcutHost.chatsAndPlace()
        return identifiers.map { id in
            let (gateway, local) = ShortcutPlace.split(id)
            guard gateway == nil || gateway == place.gatewayID,
                let bot = chats.first(where: { $0.id == local && $0.kind == .agent })
            else { return BotEntity(elsewhere: id) }
            return BotEntity(bot, in: place)
        }
    }

    @MainActor func suggestedEntities() async throws -> [BotEntity] {
        let (chats, place) = try await ShortcutHost.chatsAndPlace()
        return chats.filter { $0.kind == .agent }.map { BotEntity($0, in: place) }
    }

    @MainActor func entities(matching string: String) async throws -> [BotEntity] {
        try await suggestedEntities().filter { $0.name.localizedStandardContains(string) }
    }
}

/// One of a Bot's routines. Listing them reads every Bot's routines from the gateway.
struct RoutineEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Routine"
    static let defaultQuery = RoutineQuery()

    /// `<gateway>|<bot>/<routine>`: a routine's own ID is only unique within its Bot.
    let id: String
    let name: String
    let botID: Contact.ID
    let botName: String
    let routineID: Routine.ID
    let place: ShortcutPlace

    init(bot: Contact, routine: Routine, in place: ShortcutPlace) {
        id = place.id(bot.id + "/" + routine.id)
        name = routine.name
        botID = bot.id
        botName = bot.name
        routineID = routine.id
        self.place = place
    }

    init(elsewhere id: String) {
        let (gateway, local) = ShortcutPlace.split(id)
        let slash = local.firstIndex(of: "/") ?? local.endIndex
        self.id = id
        botID = String(local[..<slash])
        botName = botID
        routineID = slash < local.endIndex ? String(local[local.index(after: slash)...]) : ""
        name = routineID
        place = ShortcutPlace(gatewayID: gateway)
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(botName + place.suffix)")
    }
}

struct RoutineQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [RoutineEntity.ID]) async throws -> [RoutineEntity] {
        let model = try ShortcutHost.current().model
        let here = { (id: String) in
            let gateway = ShortcutPlace.split(id).gatewayID
            return gateway == nil || gateway == model.shortcutGatewayID
        }
        // Another gateway's routines can't be listed: the intent refuses those, naming it.
        guard identifiers.contains(where: here) else { return identifiers.map(RoutineEntity.init(elsewhere:)) }
        let routines = try await Self.routines()
        return identifiers.map { id in
            let local = ShortcutPlace.split(id).local
            guard here(id), let routine = routines.first(where: { ShortcutPlace.split($0.id).local == local })
            else { return RoutineEntity(elsewhere: id) }
            return routine
        }
    }

    @MainActor func suggestedEntities() async throws -> [RoutineEntity] {
        try await Self.routines()
    }

    @MainActor func entities(matching string: String) async throws -> [RoutineEntity] {
        try await Self.routines().filter {
            $0.name.localizedStandardContains(string) || $0.botName.localizedStandardContains(string)
        }
    }

    @MainActor private static func routines() async throws -> [RoutineEntity] {
        let (_, place) = try await ShortcutHost.chatsAndPlace()
        let model = try ShortcutHost.current().model
        return await model.routinesForShortcut().map { RoutineEntity(bot: $0.bot, routine: $0.routine, in: place) }
    }
}
