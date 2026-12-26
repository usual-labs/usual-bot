import Foundation

/// Pictures that came together in a reply: two or more picture blocks next to each other.
/// A run piles; a picture with anything else beside it stays a block of its own.
enum PictureRun {
    /// A stretch of a reply after picture runs have been gathered.
    enum Piece: Equatable {
        case block(MarkdownBlock)
        case pile([MarkdownBlock])
    }

    /// A `.media` whose file is an image, or a Markdown image.
    static func isPicture(_ block: MarkdownBlock) -> Bool {
        switch block {
        case .media(let path, _): MediaLoading.kind(of: path) == .image
        case .image: true
        default: false
        }
    }

    /// Gathers runs of two or more pictures. Everything else stays a block.
    static func parts(_ blocks: [MarkdownBlock]) -> [Piece] {
        var parts: [Piece] = []
        var run: [MarkdownBlock] = []
        func flush() {
            if run.count >= 2 {
                parts.append(.pile(run))
            } else {
                parts += run.map { .block($0) }
            }
            run = []
        }
        for block in blocks {
            if isPicture(block) {
                run.append(block)
            } else {
                flush()
                parts.append(.block(block))
            }
        }
        flush()
        return parts
    }

    /// A reply (or a text part of one) that is only one pile, with no words and no other block.
    static func isBarePile(_ blocks: [MarkdownBlock]) -> Bool {
        let parts = parts(blocks)
        guard parts.count == 1, case .pile = parts[0] else { return false }
        return true
    }

    /// The same answer, remembered by the reply's text. A row asks on every render; the parse
    /// stays in `MarkdownBlock.blocks(of:)`, and a later ask does not parse again.
    @MainActor static func isBarePile(of text: String) -> Bool {
        if let known = barePiles.value(text) { return known }
        let known = isBarePile(MarkdownBlock.blocks(of: text))
        barePiles.keep(known, for: text)
        return known
    }

    @MainActor private static var barePiles = RecentCache<String, Bool>(limit: 500)

    /// The pile's identity: its place in the reply, and the first picture, so later pictures
    /// only change the count. Two piles that start with the same picture stay distinct.
    static func identity(_ blocks: [MarkdownBlock], at index: Int) -> String {
        let picture: String
        switch blocks.first {
        case .media(let path, _): picture = path
        case .image(let url, _): picture = url.absoluteString
        default: picture = ""
        }
        return "pile:\(index):\(picture)"
    }
}
