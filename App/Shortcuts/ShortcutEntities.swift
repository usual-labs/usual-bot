import AppIntents
import Foundation
import HermesKit

/// A Bot or a room, as Siri and Shortcuts name it: the sidebar's, on the gateway in use.
struct ChatEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chat"
    static let defaultQuery = ChatQuery()

    let id: String
    let name: String
    let isRoom: Bool

    init(_ contact: Contact) {
        id = contact.id
        name = contact.name
        if case .room = contact.kind { isRoom = true } else { isRoom = false }
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: isRoom ? "Room" : "Bot")
    }
}

struct ChatQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [ChatEntity.ID]) async throws -> [ChatEntity] {
        let chats = try await ShortcutHost.chats()
        return identifiers.compactMap { id in chats.first { $0.id == id }.map(ChatEntity.init) }
    }

    @MainActor func suggestedEntities() async throws -> [ChatEntity] {
        try await ShortcutHost.chats().map(ChatEntity.init)
    }

    @MainActor func entities(matching string: String) async throws -> [ChatEntity] {
        try await ShortcutHost.chats().filter { $0.name.localizedStandardContains(string) }.map(ChatEntity.init)
    }
}

/// A Bot, for what only a Bot does: answer one question, or take a voice chat. Rooms aren't offered.
struct BotEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
    static let defaultQuery = BotQuery()

    let id: String
    let name: String

    init(_ contact: Contact) {
        id = contact.id
        name = contact.name
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)")
    }
}

struct BotQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [BotEntity.ID]) async throws -> [BotEntity] {
        let bots = try await Self.bots()
        return identifiers.compactMap { id in bots.first { $0.id == id }.map(BotEntity.init) }
    }

    @MainActor func suggestedEntities() async throws -> [BotEntity] {
        try await Self.bots().map(BotEntity.init)
    }

    @MainActor func entities(matching string: String) async throws -> [BotEntity] {
        try await Self.bots().filter { $0.name.localizedStandardContains(string) }.map(BotEntity.init)
    }

    @MainActor private static func bots() async throws -> [Contact] {
        try await ShortcutHost.chats().filter { $0.kind == .agent }
    }
}

/// One of a Bot's routines. Listing them reads every Bot's routines from the gateway.
struct RoutineEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Routine"
    static let defaultQuery = RoutineQuery()

    /// `<bot>/<routine>`: a routine's own ID is only unique within its Bot.
    let id: String
    let name: String
    let botID: Contact.ID
    let botName: String
    let routineID: Routine.ID

    init(bot: Contact, routine: Routine) {
        id = bot.id + "/" + routine.id
        name = routine.name
        botID = bot.id
        botName = bot.name
        routineID = routine.id
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(botName)")
    }
}

struct RoutineQuery: EntityStringQuery {
    @MainActor func entities(for identifiers: [RoutineEntity.ID]) async throws -> [RoutineEntity] {
        let routines = try await Self.routines()
        return identifiers.compactMap { id in routines.first { $0.id == id } }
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
        _ = try await ShortcutHost.chats()
        let model = try ShortcutHost.current().model
        return await model.routinesForShortcut().map { RoutineEntity(bot: $0.bot, routine: $0.routine) }
    }
}
