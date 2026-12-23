import Foundation

/// Under the message box: what was dropped or pasted that isn't attached, and why.
struct AttachmentNotice: Equatable, Sendable {
    let text: String
    /// Copies the app kept of files that would otherwise be gone, for Show in Finder.
    let kept: [URL]
    /// `text` and shorter ways to say it, longest first: the line shows the first that fits in
    /// two lines, a long name cut in its middle before the sentence loses its end.
    var variants: [String] = []

    init(text: String, kept: [URL], variants: [String] = []) {
        self.text = text
        self.kept = kept
        self.variants = variants.isEmpty ? [text] : variants
    }
}

extension DroppedItems {
    struct Problem: Error {
        enum Reason {
            case unreadable, folder, tooLarge(Int)
            /// Read after you'd left the chat it was dropped on.
            case chatLeft
        }

        let name: String?
        let reason: Reason
        /// What Show in Finder shows: a copy of ours, or the original where it lasts.
        var kept: URL?
        /// `kept` is a copy, which the notice says.
        var copied = true

        var traced: String {
            switch reason {
            case .unreadable: "unreadable"
            case .folder: "folder"
            case .tooLarge(let limit): "tooLarge limit=\(limit)"
            case .chatLeft: "chatLeft"
            }
        }

        static func notice(_ problems: [Problem]) -> AttachmentNotice? {
            guard let first = problems.first else { return nil }
            let kept = problems.compactMap(\.kept)
            let copies = problems.contains { $0.kept != nil && $0.copied }
            guard problems.count == 1 else {
                let left = problems.allSatisfy { if case .chatLeft = $0.reason { true } else { false } }
                let text =
                    left
                    ? String(
                        localized: "\(problems.count) files aren't attached: you left the chat they were dropped on.")
                    : String(
                        localized: "\(problems.count) files aren't attached: they couldn't be read or are too big.")
                return AttachmentNotice(
                    text: text + (copies ? " " + String(localized: "Copies are kept.") : ""), kept: kept)
            }
            let after = copies ? " " + String(localized: "A copy is kept.") : ""
            // Longest first: the whole name, then the name cut shorter, then the shorter sentence.
            var variants: [String] = []
            for long in [true, false] {
                for length in [Int.max, 40, 28, 18, 12] {
                    let named = first.name.map { "“\(cut($0, to: length))”" }
                    let text = sentence(first.reason, named: named, long: long) + after
                    if !variants.contains(text) { variants.append(text) }
                }
            }
            return AttachmentNotice(text: variants[0], kept: kept, variants: variants)
        }

        private static func sentence(_ reason: Reason, named: String?, long: Bool) -> String {
            switch reason {
            case .unreadable:
                if let named {
                    return long
                        ? String(localized: "\(named) couldn't be read, so it isn't attached.")
                        : String(localized: "\(named) couldn't be read.")
                }
                return String(localized: "That item couldn't be read, so it isn't attached.")
            case .folder:
                let named = named ?? String(localized: "That")
                return long
                    ? String(localized: "\(named) is a folder, so it isn't attached. Drop the files in it.")
                    : String(localized: "\(named) is a folder, so it isn't attached.")
            case .tooLarge(let limit):
                let named = named ?? String(localized: "That file")
                let size = megabytes(limit)
                return long
                    ? String(localized: "\(named) is over the \(size) MB limit, so it isn't attached.")
                    : String(localized: "\(named) is over the \(size) MB limit.")
            case .chatLeft:
                let named = named ?? String(localized: "That file")
                return long
                    ? String(localized: "\(named) isn't attached: you left the chat it was dropped on.")
                    : String(localized: "\(named) isn't attached: you left its chat.")
            }
        }

        /// As the app says limits elsewhere: a chat's are binary megabytes (50 MB is 52,428,800
        /// bytes), a room's decimal ones (`RoomThread.maxFileBytes`, 15,000,000 bytes, "15 MB").
        static func megabytes(_ bytes: Int) -> Int {
            bytes % 1_000_000 == 0 ? bytes / 1_000_000 : bytes / 1024 / 1024
        }

        /// A long name cut in its middle, its start and end (the extension) left: "Screen
        /// Recording 2026-…14.02.11.mov".
        static func cut(_ name: String, to length: Int) -> String {
            guard name.count > length else { return name }
            let tail = (length - 1) / 2
            return String(name.prefix(length - 1 - tail)) + "…" + String(name.suffix(tail))
        }
    }
}
