import Foundation
import Observation

/// Chats put away until later. A snoozed chat leaves the sidebar's sections for a Snoozed list at
/// the end, and comes back, at the top, when its time is up or when it needs you. Snoozes stay on
/// this device: Hermes has nowhere to keep one, and the official app wouldn't read it.
@MainActor
@Observable
public final class ChatSnoozes {
    public enum Length: String, CaseIterable, Sendable {
        case hour
        case tomorrow
        case nextWeek
    }

    /// When each snoozed chat comes back.
    public private(set) var until: [Contact.ID: Date] = [:]
    /// When each chat came back, which keeps it at the top until something newer comes.
    public private(set) var returned: [Contact.ID: Date] = [:]

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var storageKey: String?
    @ObservationIgnored private var timer: Task<Void, Never>?
    /// Reads the clock; tests set it.
    @ObservationIgnored var now: () -> Date = { .now }

    /// The hour the next day and the next week start at.
    nonisolated static let morning = 9
    /// How long a chat stays at the top after it comes back, unless something newer comes first.
    static let returnLasts: TimeInterval = 7 * 24 * 3600

    private struct Stored: Codable {
        var until: [Contact.ID: Date]
        var returned: [Contact.ID: Date]
    }

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    // MARK: - Reading

    /// When `id` comes back, if it's snoozed.
    public func snoozedUntil(_ id: Contact.ID) -> Date? {
        until[id]
    }

    /// When a snooze of `length` started at `now` ends: in an hour, tomorrow at 9 AM, or next
    /// Monday at 9 AM (tomorrow, from a Sunday).
    public nonisolated static func end(
        of length: Length, from now: Date, calendar: Calendar = .current
    ) -> Date {
        switch length {
        case .hour:
            return now.addingTimeInterval(3600)
        case .tomorrow:
            let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
            return calendar.date(bySettingHour: morning, minute: 0, second: 0, of: tomorrow) ?? tomorrow
        case .nextWeek:
            var monday = DateComponents()
            monday.weekday = 2
            monday.hour = morning
            let next = calendar.nextDate(
                after: calendar.startOfDay(for: now).addingTimeInterval(24 * 3600 - 1), matching: monday,
                matchingPolicy: .nextTime)
            return next ?? now.addingTimeInterval(7 * 24 * 3600)
        }
    }

    // MARK: - Changing

    public func snooze(_ id: Contact.ID, for length: Length) {
        snooze(id, until: Self.end(of: length, from: now()))
    }

    public func snooze(_ id: Contact.ID, until date: Date) {
        guard date > now() else { return wake(id) }
        until[id] = date
        returned[id] = nil
        changed()
    }

    /// Brings a snoozed chat back now, at the top: by hand, or because it needs you.
    public func wake(_ id: Contact.ID) {
        guard until.removeValue(forKey: id) != nil else { return }
        returned[id] = now()
        changed()
    }

    /// Brings back the chats whose time is up.
    func expire() {
        let now = self.now()
        let due = until.filter { $0.value <= now }.map(\.key)
        let stale = returned.filter { now.timeIntervalSince($0.value) > Self.returnLasts }.map(\.key)
        guard !due.isEmpty || !stale.isEmpty else { return schedule() }
        for id in due {
            until[id] = nil
            returned[id] = now
        }
        for id in stale { returned[id] = nil }
        changed()
    }

    /// A Bot renamed on the gateway keeps its snooze.
    func renameAgent(from old: Contact.ID, to new: Contact.ID) {
        guard until[old] != nil || returned[old] != nil else { return }
        until[new] = until.removeValue(forKey: old)
        returned[new] = returned.removeValue(forKey: old)
        changed()
    }

    /// Drops the snooze of a chat that's gone.
    func forget(_ id: Contact.ID) {
        guard until[id] != nil || returned[id] != nil else { return }
        until[id] = nil
        returned[id] = nil
        changed()
    }

    private func changed() {
        persist()
        schedule()
    }

    /// Wakes the next chat due at its time. `ContinuousClock` keeps counting while the device
    /// sleeps, so a chat due meanwhile comes back as the app does.
    private func schedule() {
        timer?.cancel()
        guard let next = until.values.min() else {
            timer = nil
            return
        }
        let wait = max(next.timeIntervalSince(now()), 0) + 0.5
        timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled else { return }
            self?.expire()
        }
    }

    // MARK: - This device

    /// Loads what this device keeps for `gateway`, bringing back what came due meanwhile.
    func load(for gateway: GatewayAddress) {
        let key = "chatSnoozes-\(gateway.baseURL.absoluteString)"
        storageKey = key
        let stored = defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) }
        until = stored?.until ?? [:]
        returned = stored?.returned ?? [:]
        expire()
    }

    /// Forgets everything on signing out.
    func clear() {
        if let storageKey { defaults.removeObject(forKey: storageKey) }
        unload()
    }

    /// Lets go of this gateway's, which stay on this device for coming back to it.
    func unload() {
        timer?.cancel()
        timer = nil
        storageKey = nil
        until = [:]
        returned = [:]
    }

    private func persist() {
        guard let storageKey else { return }
        defaults.set(try? JSONEncoder().encode(Stored(until: until, returned: returned)), forKey: storageKey)
    }

    #if DEBUG
        /// The demo's snoozes, which aren't saved.
        func showDemo(until: [Contact.ID: Date], returned: [Contact.ID: Date] = [:]) {
            storageKey = nil
            self.until = until
            self.returned = returned
            schedule()
        }
    #endif
}
