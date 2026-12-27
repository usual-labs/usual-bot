import ExpoModulesCore

/// What `index.ts` calls. Which Bot may use what is the app's code's to know (`src/phone/access.ts`);
/// this asks iOS and does what a request says.
public final class PhoneDataModule: Module, @unchecked Sendable {
  @MainActor private static let phone = NativePhone()

  public func definition() -> ModuleDefinition {
    Name("PhoneData")

    AsyncFunction("permissions") { () async -> [String: String] in
      await MainActor.run {
        Dictionary(uniqueKeysWithValues: PhoneKind.allCases.map { ($0.rawValue, Self.word(Self.phone.permission($0))) })
      }
    }

    AsyncFunction("ask") { (name: String) async -> String in
      guard let kind = PhoneKind(rawValue: name) else { return "denied" }
      return Self.word(await Self.phone.ask(kind))
    }

    AsyncFunction("calendars") { () async -> [[String: Any]] in
      await Self.phone.calendars().map { ["id": $0.id, "title": $0.title, "writable": $0.writable] }
    }

    // `arguments` and the answer are JSON: their shape is the Bot's and the plugin's.
    AsyncFunction("run") { (operation: String, arguments: String, grants: [String], calendarIDs: [String], inForeground: Bool) async throws -> String in
      let given = (try? JSONDecoder().decode([String: JSONValue].self, from: Data(arguments.utf8))) ?? [:]
      let shared = await Self.phone.calendars().filter { calendarIDs.contains($0.id) }
      let scope = PhoneScope(
        grants: Set(grants), calendars: shared, contactFields: grants.contains("contacts.read") ? PhoneChoices.contactFields : [])
      let result = await Self.phone.run(PhoneRequest(operation: operation, arguments: given), scope: scope, inForeground: inForeground)
      return String(decoding: try JSONEncoder().encode(result.json), as: UTF8.self)
    }
  }

  private static func word(_ permission: PhonePermission) -> String {
    switch permission {
    case .notAsked: "notAsked"
    case .allowed: "allowed"
    case .denied: "denied"
    }
  }
}
