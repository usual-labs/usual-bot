import Foundation

/// How dictated words are coloured while they arrive: earlier words ink, the newest chunk grey
/// until it has been there 0.4 s. Chunks are recorded where the box is written, so on-device
/// and gateway dictation both feed this.
enum DictatedInk {
    /// Seconds a newly written chunk stays grey, and the settle's animation.
    static let settle: TimeInterval = 0.4

    struct Chunk: Equatable {
        var text: String
        var landed: Date
    }

    struct Run: Equatable {
        var text: String
        /// `true` once this run is ink; `false` while it is still the newest grey chunk.
        var settled: Bool
    }

    /// The chunks after a write. An append keeps earlier chunks on their own clocks and adds the
    /// new tail. A rewrite keeps the common prefix and draws the changed tail as newest.
    static func chunks(from previous: String, to next: String, existing: [Chunk], at now: Date) -> [Chunk] {
        guard next != previous else { return existing }
        guard !next.isEmpty else { return [] }
        var held = existing
        if held.map(\.text).joined() != previous {
            held = previous.isEmpty ? [] : [Chunk(text: previous, landed: now.addingTimeInterval(-settle))]
        }
        let prefix = commonPrefix(previous, next)
        var kept: [Chunk] = []
        var consumed = ""
        for chunk in held {
            let candidate = consumed + chunk.text
            if prefix.hasPrefix(candidate) {
                kept.append(chunk)
                consumed = candidate
            } else if prefix.hasPrefix(consumed) {
                let remain = String(prefix.dropFirst(consumed.count))
                if !remain.isEmpty { kept.append(Chunk(text: remain, landed: chunk.landed)) }
                consumed = prefix
                break
            } else {
                break
            }
        }
        if consumed != prefix {
            let extra = String(prefix.dropFirst(consumed.count))
            if !extra.isEmpty {
                kept.append(Chunk(text: extra, landed: now.addingTimeInterval(-settle)))
            }
        }
        let tail = String(next.dropFirst(prefix.count))
        if !tail.isEmpty { kept.append(Chunk(text: tail, landed: now)) }
        return kept
    }

    static func runs(_ chunks: [Chunk], at now: Date, reduceMotion: Bool) -> [Run] {
        chunks.compactMap { chunk in
            guard !chunk.text.isEmpty else { return nil }
            let settled = reduceMotion || now.timeIntervalSince(chunk.landed) >= settle
            return Run(text: chunk.text, settled: settled)
        }
    }

    /// Adjacent runs of the same colour, for drawing.
    static func drawn(_ runs: [Run]) -> [Run] {
        runs.reduce(into: []) { drawn, run in
            if let last = drawn.last, last.settled == run.settled {
                drawn[drawn.count - 1].text += run.text
            } else {
                drawn.append(run)
            }
        }
    }

    private static func commonPrefix(_ a: String, _ b: String) -> String {
        String(zip(a, b).prefix { $0 == $1 }.map(\.0))
    }
}
