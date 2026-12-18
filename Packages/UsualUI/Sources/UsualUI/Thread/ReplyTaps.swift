/// Which of the Bots' messages tap as they arrive. A turn that works through tools brings several
/// on the way to its reply, often five in ten seconds, and a firm tap for each would buzz: so the
/// first message of a turn taps, and the turn's end taps again when more came after it, for the
/// reply that ends it. A message with no turn running, such as a routine's, taps on its own.
struct ReplyTaps {
    struct Seen: Equatable {
        /// The transcript's load: a reloaded one counts afresh, as its messages aren't arriving.
        var load = 0
        var replies: Int
        var running: Bool
    }

    private var seen: Seen?
    /// This turn's first message tapped.
    private var tapped = false
    /// Messages came after it, not tapped for yet.
    private var more = false

    /// Takes in the conversation as it is now, and answers whether to tap.
    mutating func update(_ now: Seen) -> Bool {
        defer { seen = now }
        guard let before = seen, before.load == now.load else {
            tapped = false
            more = false
            return false
        }
        var tap = false
        if now.replies > before.replies {
            if tapped {
                more = true
            } else {
                tapped = true
                tap = true
            }
        }
        if !now.running {
            if more { tap = true }
            tapped = false
            more = false
        }
        return tap
    }
}
