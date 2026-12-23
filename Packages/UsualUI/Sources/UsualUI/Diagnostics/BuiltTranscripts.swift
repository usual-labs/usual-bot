import HermesKit

/// The conversations built in the window, the one shown and those kept for switching back, with
/// how many items each has, how many of them are built (the transcript window) and how many
/// times it was reloaded: what a diagnostics sample says of them. A kept chat's built rows only
/// grow until a reload, and every built row is measured on each layout, so these are what to
/// watch the longer the app runs.
///
/// Each body notes its own, recording or not, so a chat kept since before recording started is
/// still counted: one dictionary write, nothing looked up.
@MainActor enum BuiltTranscripts {
    struct Size: Equatable {
        var items: Int
        var built: Int
        var reloads: Int
    }

    private(set) static var sizes: [String: Size] = [:]

    static func note(_ id: String, items: Int, built: Int, reloads: Int) {
        let size = Size(items: items, built: built, reloads: reloads)
        if sizes[id] != size { sizes[id] = size }
    }

    static func forget(_ id: String) { sizes[id] = nil }

    /// `kept_items=…,… kept_built=…,… kept_reloads=…,… items_total= built_total= built_max=`, largest
    /// first. Counts only: never which chat.
    static func fields(_ sizes: [Size]) -> String {
        let sorted = sizes.sorted { ($0.built, $0.items) > ($1.built, $1.items) }
        func list(_ value: (Size) -> Int) -> String { sorted.map { String(value($0)) }.joined(separator: ",") }
        return Trace.fields(
            "transcripts=\(sorted.count)",
            sorted.isEmpty ? "" : "kept_items=\(list(\.items)) kept_built=\(list(\.built))",
            sorted.isEmpty ? "" : "kept_reloads=\(list(\.reloads))",
            "items_total=\(sorted.reduce(0) { $0 + $1.items })",
            "built_total=\(sorted.reduce(0) { $0 + $1.built })",
            "built_max=\(sorted.first?.built ?? 0)")
    }
}
