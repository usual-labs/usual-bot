import AlarmKit
import Foundation
import SwiftUI

/// Alarms and timers a Bot sets, which ring through Silent mode and Focus. iOS lets an app see only its
/// own, and not what they're called or for whom, so that's kept here.
enum PhoneAlarms {
  private struct Kept: Codable {
    let profile: String
    let label: String
    let isTimer: Bool
    var rings: Date?
  }
  private static let key = "phoneAlarms"
  private static let snooze: TimeInterval = 9 * 60
  private static let days: [(name: String, day: Locale.Weekday)] = [
    ("monday", .monday), ("tuesday", .tuesday), ("wednesday", .wednesday), ("thursday", .thursday), ("friday", .friday), ("saturday", .saturday),
    ("sunday", .sunday),
  ]

  static func permission() -> String {
    switch AlarmManager.shared.authorizationState {
    case .authorized: "allowed"
    case .notDetermined: "notAsked"
    default: "denied"
    }
  }

  static func ask() async -> String {
    _ = try? await AlarmManager.shared.requestAuthorization()
    return permission()
  }

  static func run(_ operation: String, _ arguments: [String: JSONValue], profile: String) async -> PhoneResult {
    guard permission() == "allowed" else { return .unavailable(PhoneWords.notShared) }
    let label = arguments["label"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    switch operation {
    case "alarms.list": return .succeeded(["alarms": .array(list(profile))])
    case "alarms.create": return await create(arguments, label: label.isEmpty ? "Alarm" : label, profile: profile)
    case "timers.start":
      guard let seconds = arguments["duration_seconds"]?.phoneNumber, (1...86400).contains(seconds) else {
        return .failed("duration_seconds is between 1 and 86400.")
      }
      return await start(seconds, label: label.isEmpty ? "Timer" : label, profile: profile)
    case "alarms.cancel":
      guard let id = arguments["id"]?.stringValue, cancel(id, profile: profile) else {
        return .failed("There's no such alarm or timer. mobile_alarms_list has the ones there are.")
      }
      return .succeeded(["id": .string(id), "cancelled": .bool(true)])
    default: return .unavailable(PhoneWords.notSupported)
    }
  }

  /// The ones there still are, soonest first where that's known.
  static func list(_ profile: String) -> [JSONValue] {
    let there = Dictionary(uniqueKeysWithValues: ((try? AlarmManager.shared.alarms) ?? []).map { ($0.id.uuidString, $0) })
    let kept = kept().filter { there[$0.key] != nil }
    keep(kept)
    return kept.filter { $0.value.profile == profile }
      .sorted { ($0.value.rings ?? .distantFuture, $0.key) < ($1.value.rings ?? .distantFuture, $1.key) }
      .map { describe(there[$0.key]!, $0.value) }
  }

  static func cancel(_ id: String, profile: String) -> Bool {
    guard kept()[id]?.profile == profile, let alarm = UUID(uuidString: id) else { return false }
    guard (try? AlarmManager.shared.cancel(id: alarm)) != nil else { return false }
    var left = kept()
    left[id] = nil
    keep(left)
    return true
  }

  private static func create(_ arguments: [String: JSONValue], label: String, profile: String) async -> PhoneResult {
    let schedule: Alarm.Schedule
    var rings: Date?
    if let at = arguments["at"]?.stringValue {
      guard let date = PhoneTime.date(at) else { return .failed("at is an ISO 8601 date and time with a time zone.") }
      guard date > .now else { return .failed("That time has passed.") }
      schedule = .fixed(date)
      rings = date
    } else {
      let parts = arguments["time"]?.stringValue?.split(separator: ":").compactMap { Int($0) } ?? []
      guard parts.count == 2, (0...23).contains(parts[0]), (0...59).contains(parts[1]) else { return .failed("time is a 24-hour HH:MM.") }
      let named = arguments["weekdays"]?.phoneItems?.compactMap(\.stringValue) ?? []
      let weekdays = days.filter { named.contains($0.name) }.map(\.day)
      guard weekdays.count == Set(named).count else { return .failed("weekdays are named in English, such as monday.") }
      schedule = .relative(.init(time: .init(hour: parts[0], minute: parts[1]), repeats: weekdays.isEmpty ? .never : .weekly(weekdays)))
      if weekdays.isEmpty { rings = Calendar.current.nextDate(after: .now, matching: DateComponents(hour: parts[0], minute: parts[1]), matchingPolicy: .nextTime) }
    }
    let title = LocalizedStringResource(stringLiteral: label)
    let again = AlarmButton(text: "Snooze", textColor: .white, systemImageName: "zzz")
    let attributes = AlarmAttributes(
      presentation: AlarmPresentation(alert: alert(title, again: again), countdown: .init(title: title)),
      metadata: PhoneAlarmLook(label: label, isTimer: false), tintColor: .orange)
    return await set(
      .init(countdownDuration: .init(preAlert: nil, postAlert: snooze), schedule: schedule, attributes: attributes),
      Kept(profile: profile, label: label, isTimer: false, rings: rings))
  }

  private static func start(_ seconds: TimeInterval, label: String, profile: String) async -> PhoneResult {
    let title = LocalizedStringResource(stringLiteral: label)
    let attributes = AlarmAttributes(
      presentation: AlarmPresentation(alert: alert(title), countdown: .init(title: title)),
      metadata: PhoneAlarmLook(label: label, isTimer: true), tintColor: .orange)
    return await set(
      .timer(duration: seconds, attributes: attributes), Kept(profile: profile, label: label, isTimer: true, rings: .now.addingTimeInterval(seconds)))
  }

  private static func alert(_ title: LocalizedStringResource, again: AlarmButton? = nil) -> AlarmPresentation.Alert {
    if #available(iOS 26.1, *) { return .init(title: title, secondaryButton: again, secondaryButtonBehavior: again == nil ? nil : .countdown) }
    return .init(
      title: title, stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill"), secondaryButton: again,
      secondaryButtonBehavior: again == nil ? nil : .countdown)
  }

  private static func set(_ configuration: AlarmManager.AlarmConfiguration<PhoneAlarmLook>, _ about: Kept) async -> PhoneResult {
    let id = UUID()
    do {
      let alarm = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
      var all = kept()
      all[id.uuidString] = about
      keep(all)
      return .succeeded(describe(alarm, about))
    } catch AlarmManager.AlarmError.maximumLimitReached {
      return .failed("The iPhone has as many alarms from Usual Bot as iOS allows. Cancel one first.")
    } catch {
      return .failed("The iPhone didn't set it: \(error.localizedDescription)")
    }
  }

  private static func describe(_ alarm: Alarm, _ about: Kept) -> JSONValue {
    var value: [String: JSONValue] = [
      "id": .string(alarm.id.uuidString), "label": .string(about.label), "kind": about.isTimer ? "timer" : "alarm", "state": .string("\(alarm.state)"),
    ]
    if let rings = about.rings { value["rings_at"] = .string(PhoneTime.string(rings)) }
    if case .relative(let time) = alarm.schedule {
      value["time"] = .string(String(format: "%02d:%02d", time.time.hour, time.time.minute))
      if case .weekly(let weekdays) = time.repeats { value["weekdays"] = .array(days.filter { weekdays.contains($0.day) }.map { .string($0.name) }) }
    }
    return .object(value)
  }

  private static func kept() -> [String: Kept] {
    UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([String: Kept].self, from: $0) } ?? [:]
  }

  private static func keep(_ all: [String: Kept]) { UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: key) }
}
