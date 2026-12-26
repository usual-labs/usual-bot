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

    /// The pile's identity: the first picture, so later pictures only change the count.
    static func identity(_ blocks: [MarkdownBlock]) -> String {
        guard let first = blocks.first else { return "pile" }
        switch first {
        case .media(let path, _): return "pile:\(path)"
        case .image(let url, _): return "pile:\(url.absoluteString)"
        default: return "pile"
        }
    }
}
