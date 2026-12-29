import ExpoModulesCore

/// What `index.ts` calls. Which Bot may use what is the app's code's to know (`src/phone/access.ts`);
/// this asks iOS and does what a request says.
public final class PhoneDataModule: Module, @unchecked Sendable {
  @MainActor private static let phone = NativePhone()

  public func definition() -> ModuleDefinition {
    Name("PhoneData")

    AsyncFunction("permissions") { () async -> [String: String] in
      var all = await MainActor.run {
        Dictionary(uniqueKeysWithValues: PhoneKind.allCases.map { ($0.rawValue, Self.word(Self.phone.permission($0))) })
      }
      all["health"] = await PhoneHealth.permission(logging: false)
      all["healthLog"] = await PhoneHealth.permission(logging: true)
      all["alarms"] = PhoneAlarms.permission()
      return all
    }

    AsyncFunction("ask") { (name: String) async -> String in
      switch name {
      case "health", "healthLog": return await PhoneHealth.ask(logging: name == "healthLog")
      case "alarms": return await PhoneAlarms.ask()
      default:
        guard let kind = PhoneKind(rawValue: name) else { return "denied" }
        return Self.word(await Self.phone.ask(kind))
      }
    }

    AsyncFunction("calendars") { () async -> [[String: Any]] in
      await Self.phone.calendars().map { ["id": $0.id, "title": $0.title, "writable": $0.writable] }
    }

    // The Health categories a Bot can read, and the ones you let it log.
    Function("healthMetrics") { () -> [String] in PhoneHealth.readable }
    AsyncFunction("healthLogs") { () -> [String] in PhoneHealth.loggable() }

    // The alarms and timers a Bot set and that still are, as it's told of them.
    AsyncFunction("alarms") { (profile: String) throws -> String in
      String(decoding: try JSONEncoder().encode(PhoneAlarms.list(profile)), as: UTF8.self)
    }
    AsyncFunction("cancelAlarm") { (id: String, profile: String) -> Bool in PhoneAlarms.cancel(id, profile: profile) }

    // `arguments` and the answer are JSON: their shape is the Bot's and the plugin's.
    AsyncFunction("run") { (operation: String, arguments: String, grants: [String], calendarIDs: [String], profile: String, inForeground: Bool) async throws -> String in
      let given = (try? JSONDecoder().decode([String: JSONValue].self, from: Data(arguments.utf8))) ?? [:]
      switch operation {
      case "health.summary": return try Self.text(await PhoneHealth.summary(given))
      case "health.log": return try Self.text(await PhoneHealth.log(given))
      case "alarms.list", "alarms.create", "alarms.cancel", "timers.start":
        return try Self.text(await PhoneAlarms.run(operation, given, profile: profile))
      default: break
      }
      let shared = await Self.phone.calendars().filter { calendarIDs.contains($0.id) }
      let scope = PhoneScope(
        grants: Set(grants), calendars: shared, contactFields: grants.contains("contacts.read") ? PhoneChoices.contactFields : [])
      return try Self.text(await Self.phone.run(PhoneRequest(operation: operation, arguments: given), scope: scope, inForeground: inForeground))
    }
  }

  private static func text(_ result: PhoneResult) throws -> String {
    String(decoding: try JSONEncoder().encode(result.json), as: UTF8.self)
  }

  private static func word(_ permission: PhonePermission) -> String {
    switch permission {
    case .notAsked: "notAsked"
    case .allowed: "allowed"
    case .denied: "denied"
    }
  }
}
