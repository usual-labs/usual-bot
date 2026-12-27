import Foundation

// What `NativePhone` and its parts, the SwiftUI app's files (`scripts/swift.mjs` puts them here), need
// of the rest of that app. As in HermesKit's `HermesMobile.swift` and `PhoneAccess.swift`.

@MainActor
public protocol PhoneDevice: AnyObject {
  func permission(_ kind: PhoneKind) -> PhonePermission
  func ask(_ kind: PhoneKind) async -> PhonePermission
  func calendars() -> [PhoneCalendar]
  func run(_ request: PhoneRequest, scope: PhoneScope, inForeground: Bool) async -> PhoneResult
}

public struct PhoneRequest: Sendable {
  public let operation: String
  public let arguments: [String: JSONValue]
}

public struct PhoneResult: Sendable {
  let status: String
  let data: JSONValue?
  let error: String?

  static func succeeded(_ data: JSONValue) -> PhoneResult { PhoneResult(status: "succeeded", data: data, error: nil) }
  static func unavailable(_ error: String) -> PhoneResult { PhoneResult(status: "unavailable", data: nil, error: error) }
  static func failed(_ error: String) -> PhoneResult { PhoneResult(status: "failed", data: nil, error: error) }

  var json: JSONValue {
    var object: [String: JSONValue] = ["status": .string(status), "observed_at": .string(PhoneTime.string(.now))]
    if let data { object["data"] = data }
    if let error { object["error"] = .string(error) }
    return .object(object)
  }
}

/// In the Bot's terms: it passes them on.
enum PhoneWords {
  static let notShared =
    "The user hasn't shared this with you on their iPhone. They can turn it on in Usual Bot Trial, under What Bots Can Use."
  static let notSupported = "Usual Bot on the iPhone can't do this yet."
  static let notInForeground =
    "Location works only while Usual Bot is open on the iPhone. Ask the user to open it, then try again."
}

/// Dates as the plugin and the Bot write them: ISO 8601 with a time zone.
enum PhoneTime {
  static func string(_ date: Date) -> String { date.formatted(Date.ISO8601FormatStyle(timeZone: .current)) }

  static func date(_ text: String) -> Date? {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime]
    if let date = formatter.date(from: text) { return date }
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: text)
  }

  static func day(_ text: String) -> DateComponents? {
    let parts = text.split(separator: "-").compactMap { Int($0) }
    guard text.count == 10, parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
    return DateComponents(year: parts[0], month: parts[1], day: parts[2])
  }

  static func day(_ components: DateComponents) -> String? {
    guard let year = components.year, let month = components.month, let day = components.day else { return nil }
    return String(format: "%04d-%02d-%02d", year, month, day)
  }
}

extension JSONValue {
  var phoneItems: [JSONValue]? {
    if case .array(let items) = self { return items }
    return nil
  }

  var phoneNumber: Double? {
    if case .number(let value) = self { return value }
    return nil
  }
}

extension JSONDecoder {
  static var gateway: JSONDecoder {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }
}
