import Foundation

extension RoomThread {
    /// When each running member's turn began, from the room status's `member_activity` rows.
    /// A row's `started_at` is Unix seconds; one missing, or nowhere near now, is left out rather
    /// than shown as a wrong time.
    nonisolated static func startTimes(_ activity: [JSONValue], now: Date = .now) -> [String: Date] {
        var times: [String: Date] = [:]
        for row in activity where row["status"]?.stringValue != "queued" {
            guard let member = row["member_id"]?.stringValue,
                let date = ReplyClock.gatewayDate(row["started_at"], now: now)
            else { continue }
            times[member] = date
        }
        return times
    }
}
