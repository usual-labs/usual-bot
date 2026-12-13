import Foundation

/// A request a Bot made of this phone, claimed from Hermes Mobile's queue under a lease.
public struct PhoneRequest: Decodable, Equatable, Sendable {
    public let id: String
    /// Such as `calendar.events` or `reminders.create`.
    public let operation: String
    public let arguments: [String: JSONValue]
    /// The answer must carry it; it lapses after 35 seconds.
    public let lease: String

    public init(id: String, operation: String, arguments: [String: JSONValue], lease: String) {
        self.id = id
        self.operation = operation
        self.arguments = arguments
        self.lease = lease
    }
}

/// This phone's answer to a `PhoneRequest`: `DeviceResult` in the plugin's `openapi.yaml`.
public struct PhoneResult: Equatable, Sendable {
    public enum Status: String, Sendable {
        case succeeded
        /// The phone can't do it: no permission, or not here (location in the background).
        case unavailable
        case failed
    }

    public var status: Status
    public var data: JSONValue?
    public var error: String?
    public var observedAt: Date

    public init(status: Status, data: JSONValue? = nil, error: String? = nil, observedAt: Date = .now) {
        self.status = status
        self.data = data
        self.error = error
        self.observedAt = observedAt
    }

    public static func succeeded(_ data: JSONValue) -> PhoneResult { PhoneResult(status: .succeeded, data: data) }
    public static func unavailable(_ error: String) -> PhoneResult { PhoneResult(status: .unavailable, error: error) }
    public static func failed(_ error: String) -> PhoneResult { PhoneResult(status: .failed, error: error) }

    /// As the plugin takes it. The Bot reads `error`, so it's written to the Bot, not to you.
    var json: JSONValue {
        var object: [String: JSONValue] = [
            "status": .string(status.rawValue), "observed_at": .string(PhoneTime.string(observedAt)),
        ]
        if let data { object["data"] = data }
        if let error { object["error"] = .string(error) }
        return .object(object)
    }
}

/// Hermes Mobile (`hermes-mobile-app-connector`), Nous's phone connector, which Hermes installs on
/// every profile from 0.23.6. It gives a Bot the `mobile_*` tools once a device shares something
/// with its profile; this app registers as that device and answers them. Its dashboard routes are
/// the contract (`openapi.yaml`); every one but `setup` is per profile (`?profile=`).
enum HermesMobile {
    static let path = "/api/plugins/hermes-mobile-app-connector"
    /// The device protocol this app speaks: grants, scope and a token per registration.
    static let protocolVersion = 2
    /// What this app does beyond its grants (`FEATURES` in `device/bridge.py`): filtered and paged
    /// reminders, lists and priorities, and editing a reminder.
    static let features = ["reminders.query", "reminders.update"]
    static let tokenHeader = "X-Hermes-Mobile-Device-Token"

    struct Setup: Decodable, Sendable {
        let protocolVersion: Int?
        let pluginVersion: String?
    }

    /// `DeviceRegistration`. The gateway encoder writes the keys in snake_case.
    struct Registration: Encodable, Sendable {
        struct Calendar: Encodable, Sendable {
            let id: String
            let title: String
            let writable: Bool
        }

        struct Scope: Encodable, Sendable {
            let calendarIds: [String]
            let calendars: [Calendar]
            let healthMetrics: [String]
            let contactFields: [String]
        }

        let name: String
        let grants: [String]
        let token: String
        let scope: Scope
        let features: [String]

        init(name: String, scope: PhoneScope, token: String) {
            self.name = name
            grants = scope.grants.sorted()
            self.token = token
            self.scope = Scope(
                calendarIds: scope.calendarIDs,
                calendars: scope.calendars.map { Calendar(id: $0.id, title: $0.title, writable: $0.writable) },
                healthMetrics: [], contactFields: scope.contactFields)
            features = HermesMobile.features
        }
    }

    private struct Registered: Decodable, Sendable {}

    private struct Claimed: Decodable, Sendable {
        let requests: [PhoneRequest]
    }

    static func setup(on auth: AuthSession) async throws -> Setup {
        try await auth.json(Setup.self, path: "\(path)/setup")
    }

    static func register(
        _ registration: Registration, device: String, profile: String, on auth: AuthSession
    ) async throws {
        _ = try await auth.json(
            Registered.self, path: "\(path)/devices/\(escape(device))?profile=\(escape(profile))", method: "PUT",
            body: registration)
    }

    /// Up to four requests for this device, each under a new lease. Read without the gateway's
    /// snake_case conversion: an argument's key is the Bot's (`calendar_ids`, `due_start`).
    static func claim(device: PhoneCredentials, profile: String, on auth: AuthSession) async throws -> [PhoneRequest] {
        let data = try await auth.raw(
            path: "\(path)/devices/\(escape(device.id))/pending?profile=\(escape(profile))", method: "POST",
            headers: [tokenHeader: device.token])
        do {
            return try JSONDecoder().decode(Claimed.self, from: data).requests
        } catch {
            throw GatewayError.invalidResponse
        }
    }

    static func answer(
        _ request: PhoneRequest, with result: PhoneResult, device: PhoneCredentials, profile: String,
        on auth: AuthSession
    ) async throws {
        let body: JSONValue = ["lease": .string(request.lease), "result": result.json]
        _ = try await auth.raw(
            path:
                "\(path)/devices/\(escape(device.id))/results/\(escape(request.id))?profile=\(escape(profile))",
            method: "POST", body: try JSONEncoder().encode(body), headers: [tokenHeader: device.token])
    }

    static func escape(_ part: String) -> String {
        part.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? part
    }
}

/// Dates as the plugin and the Bot write them: ISO 8601 with a time zone.
enum PhoneTime {
    /// In this phone's time zone, so the Bot reads the times you'd say.
    static func string(_ date: Date, in zone: TimeZone = .current) -> String {
        date.formatted(Date.ISO8601FormatStyle(timeZone: zone))
    }

    /// A date and time with a zone (`Z` or an offset), with or without fractional seconds. Nil
    /// without a zone: the plugin refuses those, so the Bot never meant one.
    static func date(_ text: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: text)
    }

    /// A `YYYY-MM-DD` day, as an all-day reminder's due date.
    static func day(_ text: String) -> DateComponents? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard text.count == 10, parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else {
            return nil
        }
        return DateComponents(year: parts[0], month: parts[1], day: parts[2])
    }

    static func day(_ components: DateComponents) -> String? {
        guard let year = components.year, let month = components.month, let day = components.day else { return nil }
        return String(format: "%04d-%02d-%02d", year, month, day)
    }
}

extension JSONValue {
    /// An array's items, as a request's arguments carry them; nil for anything else.
    var phoneItems: [JSONValue]? {
        if case .array(let items) = self { return items }
        return nil
    }

    /// A number, whole or not; nil for anything else.
    var phoneNumber: Double? {
        if case .number(let value) = self { return value }
        return nil
    }
}
