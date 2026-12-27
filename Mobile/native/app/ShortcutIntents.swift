import AppIntents
internal import NotificationAnswers
internal import ShareBox
import UIKit

// Siri and Shortcuts, in the app's own target, where iOS looks for them (`plugins/native.js` puts this
// file there). Each hands its work to the app's code and says what came of it; the Bots offered are the
// ones the app last knew (`SharedBots`), so choosing one starts nothing.

struct BotEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Bot"
  static let defaultQuery = BotQuery()

  /// `<gateway>|<Bot>`: every gateway has a `default`.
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

  var fields: [String: String] {
    let parts = id.split(separator: "|", maxSplits: 1).map(String.init)
    return ["gateway": parts.first ?? "", "chat": parts.last ?? "", "name": name]
  }
}

struct BotQuery: EntityStringQuery {
  func entities(for ids: [BotEntity.ID]) async throws -> [BotEntity] { all().filter { ids.contains($0.id) } }
  func entities(matching text: String) async throws -> [BotEntity] { all().filter { $0.name.localizedCaseInsensitiveContains(text) } }
  func suggestedEntities() async throws -> [BotEntity] { all() }

  private func all() -> [BotEntity] {
    let bots = SharedBots.read()
    let showsGateway = Set(bots.map(\.gateway)).count > 1
    return bots.map { BotEntity($0, showsGateway: showsGateway) }
  }
}

struct MessageBotIntent: AppIntent {
  static let title: LocalizedStringResource = "Message a Bot"
  static let description = IntentDescription("Sends a message to a Bot. If a reply is running, it’s queued.")
  static let supportedModes: IntentModes = .background

  @Parameter(title: "To") var bot: BotEntity
  @Parameter(title: "Message", inputOptions: String.IntentInputOptions(keyboardType: .default, multiline: true)) var text: String

  static var parameterSummary: some ParameterSummary { Summary("Send \(\.$text) to \(\.$bot)") }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await requestConfirmation(actionName: .send, dialog: "Send “\(preview(text))” to \(bot.name)?")
    _ = try await AppCode.shared.run("message", bot.fields.merging(["text": text]) { $1 }, within: 25)
    return .result(dialog: "Sent to \(bot.name).")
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
    try await requestConfirmation(actionName: .send, dialog: "Ask \(bot.name) “\(preview(text))”?")
    let answer = try await AppCode.shared.run("ask", bot.fields.merging(["text": text]) { $1 }, within: 27)["answer"] as? String ?? ""
    return .result(value: answer, dialog: "\(answer)")
  }
}

/// For the Action button or a tap on the back: something's wrong now, whatever is on screen.
struct MarkMomentIntent: AppIntent {
  static let title: LocalizedStringResource = "Mark This Moment"
  static let description = IntentDescription("Notes in the trial’s log that something was wrong just now.")
  static let supportedModes: IntentModes = .background

  func perform() async throws -> some IntentResult & ProvidesDialog {
    _ = try await AppCode.shared.run("mark", within: 10)
    return .result(dialog: "Marked.")
  }
}

struct OpenBotIntent: AppIntent {
  static let title: LocalizedStringResource = "Open a Chat"
  static let description = IntentDescription("Opens a Bot’s chat in Usual Bot Trial.")
  static let supportedModes: IntentModes = .foreground(.immediate)

  @Parameter(title: "Bot") var bot: BotEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    var link = URLComponents(string: "usualbottrial://chat")!
    link.queryItems = bot.fields.map { URLQueryItem(name: $0.key, value: $0.value) }
    await UIApplication.shared.open(link.url!)
    return .result()
  }
}

struct TrialShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AskBotIntent(), phrases: ["Ask \(\.$bot) in \(.applicationName)", "Ask a Bot in \(.applicationName)"],
      shortTitle: "Ask a Bot", systemImageName: "questionmark.bubble")
    AppShortcut(
      intent: MessageBotIntent(), phrases: ["Message \(\.$bot) in \(.applicationName)", "Message a Bot in \(.applicationName)"],
      shortTitle: "Message a Bot", systemImageName: "paperplane")
    AppShortcut(
      intent: OpenBotIntent(), phrases: ["Open \(\.$bot) in \(.applicationName)", "Open a chat in \(.applicationName)"],
      shortTitle: "Open a Chat", systemImageName: "bubble.left.and.bubble.right")
    AppShortcut(
      intent: MarkMomentIntent(), phrases: ["Mark this moment in \(.applicationName)"], shortTitle: "Mark This Moment",
      systemImageName: "flag")
  }
}

/// Found by its name (`ShareBoxModule`): a module can't see the app's own code.
@objc(TrialShortcutNames)
final class TrialShortcutNames: NSObject {
  /// The Bots changed, so Siri should learn their names.
  @objc static func refresh() { TrialShortcuts.updateAppShortcutParameters() }
}

private func preview(_ text: String) -> String {
  let line = text.split(whereSeparator: \.isNewline).joined(separator: " ")
  return line.count <= 60 ? line : String(line.prefix(59)) + "…"
}
