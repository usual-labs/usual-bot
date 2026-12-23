/// Remembers the `limit` values used most recently, and up to as many again. Two
/// generations instead of a strict order: when the newer one fills up it becomes the older, and
/// a value found in the older moves back to the newer. Emptying everything at the limit instead
/// made every open chat work out its messages again at once.
struct RecentCache<Key: Hashable, Value> {
    let limit: Int
    private var newer: [Key: Value] = [:]
    private var older: [Key: Value] = [:]

    init(limit: Int) {
        self.limit = limit
    }

    /// How many each generation holds, for diagnostics.
    var sizes: (newer: Int, older: Int) { (newer.count, older.count) }

    mutating func value(_ key: Key) -> Value? {
        if let value = newer[key] { return value }
        guard let value = older.removeValue(forKey: key) else { return nil }
        keep(value, for: key)
        return value
    }

    mutating func keep(_ value: Value, for key: Key) {
        if newer.count >= limit {
            older = newer
            newer = [:]
        }
        newer[key] = value
    }
}
