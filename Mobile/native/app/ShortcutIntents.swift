import AppIntents
internal import AppLock
internal import NotificationAnswers
internal import ShareBox
import UIKit

// Siri and Shortcuts, in the app's own target, where iOS looks for them (`plugins/native.js` puts this
// file there). Each hands its work to the app's code (`src/work.ts`) and says what came of it. The Bots
// and rooms offered are the ones the app last knew (`SharedBots`), so choosing one starts nothing;
// routines are read from the gateway.

/// A Bot or a room, as Siri and Shortcuts name it.
struct ChatEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chat"
  static let defaultQuery = ChatQuery()

  /// `<gateway>|<chat>`: every gateway has a `default`.
  let id: String
  let name: String
  let isRoom: Bool
  /// When there are two to tell apart.
  let gatewayName: String?

  init(_ bot: SharedBot, showsGateway: Bool) {
    id = bot.gateway + "|" + bot.id
    name = bot.name
    isRoom = bot.isRoom
    gatewayName = showsGateway ? bot.gatewayName : nil
  }

  var displayRepresentation: DisplayRepresentation {
    let kind = isRoom ? "Room" : "Bot"
    return DisplayRepresentation(title: "\(name)", subtitle: "\(kind + suffix)")
  }

  /// " on Work", when there are two gateways to tell apart, for confirmations.
  var suffix: String { gatewayName.map { " on \($0)" } ?? "" }
  var fields: [String: String] { chatFields(id, name) }
}

struct ChatQuery: EntityStringQuery {
  func entities(for ids: [ChatEntity.ID]) async throws -> [ChatEntity] { all().filter { ids.contains($0.id) } }
  func entities(matching text: String) async throws -> [ChatEntity] { all().filter { $0.name.localizedStandardContains(text) } }
  func suggestedEntities() async throws -> [ChatEntity] { all() }

  private func all() -> [ChatEntity] { offered { ChatEntity($0, showsGateway: $1) } }
}

/// A Bot, for what only a Bot does: answer one question, or take a voice chat.
struct BotEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
  static let defaultQuery = BotQuery()

  let id: String
  let name: String
  let gatewayName: String?

  init(_ bot: SharedBot, showsGateway: Bool) {
    id = bot.gateway + "|" + bot.id
    name = bot.name
    gatewayName = showsGateway ? bot.gatewayName : nil
  }

  var displayRepresentation: DisplayRepresentation {
    if let gatewayName { return DisplayRepresentation(title: "\(name)", subtitle: "\(gatewayName)") }
    return DisplayRepresentation(title: "\(name)")
  }

  var suffix: String { gatewayName.map { " on \($0)" } ?? "" }
  var fields: [String: String] { chatFields(id, name) }
}

struct BotQuery: EntityStringQuery {
  func entities(for ids: [BotEntity.ID]) async throws -> [BotEntity] { all().filter { ids.contains($0.id) } }
  func entities(matching text: String) async throws -> [BotEntity] { all().filter { $0.name.localizedStandardContains(text) } }
  func suggestedEntities() async throws -> [BotEntity] { all() }

  private func all() -> [BotEntity] { offered { $0.isRoom ? nil : BotEntity($0, showsGateway: $1) } }
}

/// One of a Bot's routines, on the gateway in use.
struct RoutineEntity: AppEntity, Decodable {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Routine"
  static let defaultQuery = RoutineQuery()

  let gateway: String
  let bot: String
  let botName: String
  let routine: String
  let name: String
  /// `<gateway>|<bot>/<routine>`: a routine's own ID is only unique within its Bot.
  var id: String { "\(gateway)|\(bot)/\(routine)" }

  enum CodingKeys: String, CodingKey {
    case gateway, bot, botName, name
    case routine = "id"
  }

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", subtitle: "\(botName)") }
}

struct RoutineQuery: EntityStringQuery {
  func entities(for ids: [RoutineEntity.ID]) async throws -> [RoutineEntity] { try await all().filter { ids.contains($0.id) } }
  func entities(matching text: String) async throws -> [RoutineEntity] {
    try await all().filter { $0.name.localizedStandardContains(text) || $0.botName.localizedStandardContains(text) }
  }
  func suggestedEntities() async throws -> [RoutineEntity] { try await all() }

  private func all() async throws -> [RoutineEntity] {
    let listed = try await AppCode.shared.run("routines", within: 20)["routines"] as? String ?? "[]"
    return try JSONDecoder().decode([RoutineEntity].self, from: Data(listed.utf8))
  }
}

struct MessageBotIntent: AppIntent {
  static let title: LocalizedStringResource = "Message a Bot"
  static let description = IntentDescription("Sends a message to a Bot or room. If a reply is running, it’s queued.")
  static let supportedModes: IntentModes = .background

  @Parameter(title: "To") var chat: ChatEntity
  @Parameter(title: "Message", inputOptions: String.IntentInputOptions(keyboardType: .default, multiline: true)) var text: String

  static var parameterSummary: some ParameterSummary { Summary("Send \(\.$text) to \(\.$chat)") }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await requestConfirmation(actionName: .send, dialog: "Send “\(preview(text))” to \(chat.name)\(chat.suffix)?")
    let said = try await AppCode.shared.run("message", chat.fields.merging(["text": text]) { $1 }, within: 25)["said"] as? String
    if said == "queued" { return .result(dialog: "\(chat.name) is replying. Your message is next in the queue.") }
    return .result(dialog: "Sent to \(chat.name).")
  }
}

struct AskBotIntent: AppIntent {
  static let title: LocalizedStringResource = "Ask a Bot"
  static let description = IntentDescription("Asks a Bot and returns its answer. A slow answer stays in the chat.")
  static let supportedModes: IntentModes = .background

  @Parameter(title: "Bot") var bot: BotEntity
  @Parameter(title: "Question", inputOptions: String.IntentInputOptions(keyboardType: .default, multiline: true)) var text: String

  static var parameterSummary: some ParameterSummary { Summary("Ask \(\.$bot) \(\.$text)") }

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    // Shortcuts and Siri would show the answer without asking. Sending still works, as it shows nothing.
    if await AppLockState.isLocked() { throw Refusal(words: "Usual Bot is locked. Unlock it, then try again.") }
    try await requestConfirmation(actionName: .send, dialog: "Ask \(bot.name)\(bot.suffix) “\(preview(text))”?")
    let answer = try await AppCode.shared.run("ask", bot.fields.merging(["text": text]) { $1 }, within: 27)["answer"] as? String ?? ""
    return .result(value: answer, dialog: "\(answer)")
  }
}

struct OpenChatIntent: AppIntent {
  static let title: LocalizedStringResource = "Open a Chat"
  static let description = IntentDescription("Opens a Bot’s chat or a room in Usual Bot.")
  static let supportedModes: IntentModes = .foreground(.immediate)

  @Parameter(title: "Chat") var chat: ChatEntity

  static var parameterSummary: some ParameterSummary { Summary("Open \(\.$chat)") }

  @MainActor
  func perform() async throws -> some IntentResult {
    var link = URLComponents(string: "labs.usual.UsualBot://chat")!
    link.queryItems = chat.fields.map { URLQueryItem(name: $0.key, value: $0.value) }
    await UIApplication.shared.open(link.url!)
    return .result()
  }
}

/// Not a link, so that no web page can start the microphone.
struct StartVoiceChatIntent: AppIntent {
  static let title: LocalizedStringResource = "Start a Voice Chat"
  static let description = IntentDescription("Starts a voice chat with a Bot, once any reply has finished.")
  static let supportedModes: IntentModes = .foreground(.immediate)

  @Parameter(title: "Bot") var bot: BotEntity

  static var parameterSummary: some ParameterSummary { Summary("Start a voice chat with \(\.$bot)") }

  func perform() async throws -> some IntentResult {
    _ = try await AppCode.shared.run("call", bot.fields, within: 15)
    return .result()
  }
}

struct RunRoutineIntent: AppIntent {
  static let title: LocalizedStringResource = "Run a Routine Now"
  static let description = IntentDescription("Runs a Bot’s routine now. The result goes where the routine sends it.")
  static let supportedModes: IntentModes = .background

  @Parameter(title: "Routine") var routine: RoutineEntity

  static var parameterSummary: some ParameterSummary { Summary("Run \(\.$routine) now") }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await requestConfirmation(actionName: .run, dialog: "Run “\(routine.name)” for \(routine.botName) now?")
    let name = try await AppCode.shared.run(
      "runRoutine", ["gateway": routine.gateway, "bot": routine.bot, "routine": routine.routine], within: 25)["name"] as? String
    return .result(dialog: "Started “\(name ?? routine.name)”. Its result goes where the routine sends it.")
  }
}

/// Notes in Settings › Diagnostics that this moment felt slow, with what's on screen. Runs without
/// bringing anything forward, so Back Tap or the Action button marks the screen you're on.
struct MarkSlowMomentIntent: AppIntent {
  static let title: LocalizedStringResource = "Mark a Slow Moment"
  static let description = IntentDescription("Notes in Usual Bot's diagnostics that this moment felt slow. Needs Record diagnostics on.")
  static let supportedModes: IntentModes = .background

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let marked = try await AppCode.shared.run("mark", within: 10)["marked"] as? String
    guard marked == "true" else { return .result(dialog: "Turn on Record diagnostics in Usual Bot's Settings first.") }
    return .result(dialog: "Slow moment marked.")
  }
}

struct UsualBotShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: MessageBotIntent(),
      phrases: [
        "Message \(\.$chat) in \(.applicationName)", "Send a message with \(.applicationName)", "Message a Bot in \(.applicationName)",
      ], shortTitle: "Message a Bot", systemImageName: "paperplane")
    AppShortcut(
      intent: AskBotIntent(), phrases: ["Ask \(\.$bot) in \(.applicationName)", "Ask a Bot in \(.applicationName)"],
      shortTitle: "Ask a Bot", systemImageName: "questionmark.bubble")
    AppShortcut(
      intent: OpenChatIntent(), phrases: ["Open \(\.$chat) in \(.applicationName)", "Open a chat in \(.applicationName)"],
      shortTitle: "Open a Chat", systemImageName: "bubble.left.and.bubble.right")
    AppShortcut(
      intent: StartVoiceChatIntent(), phrases: ["Talk to \(\.$bot) in \(.applicationName)", "Start a voice chat in \(.applicationName)"],
      shortTitle: "Voice Chat", systemImageName: "waveform")
    // No phrase names a routine: learning their names would read every Bot's routines each time the
    // phrases are refreshed. Siri asks which one instead.
    AppShortcut(
      intent: RunRoutineIntent(), phrases: ["Run a routine in \(.applicationName)"], shortTitle: "Run a Routine",
      systemImageName: "clock.arrow.circlepath")
    AppShortcut(
      intent: MarkSlowMomentIntent(), phrases: ["Mark a slow moment in \(.applicationName)"],
      shortTitle: "Mark Slow Moment", systemImageName: "gauge.with.needle")
  }
}

/// Found by its name (`ShareBoxModule`): a module can't see the app's own code.
@objc(UsualBotShortcutNames)
final class UsualBotShortcutNames: NSObject {
  /// The Bots changed, so Siri should learn their names.
  @objc static func refresh() { UsualBotShortcuts.updateAppShortcutParameters() }
}

struct Refusal: Error, CustomLocalizedStringResourceConvertible {
  let words: String
  var localizedStringResource: LocalizedStringResource { "\(words)" }
}

/// The app's Bots and rooms, and whether to say which gateway each is on.
private func offered<Entity>(_ make: (SharedBot, Bool) -> Entity?) -> [Entity] {
  let bots = SharedBots.read()
  let showsGateway = Set(bots.map(\.gateway)).count > 1
  return bots.compactMap { make($0, showsGateway) }
}

private func chatFields(_ id: String, _ name: String) -> [String: String] {
  let parts = id.split(separator: "|", maxSplits: 1).map(String.init)
  return ["gateway": parts.first ?? "", "chat": parts.last ?? "", "name": name]
}

/// Enough of a message to recognise it in a confirmation.
private func preview(_ text: String) -> String {
  let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
  return text.count > 140 ? String(text.prefix(140)) + "…" : text
}
