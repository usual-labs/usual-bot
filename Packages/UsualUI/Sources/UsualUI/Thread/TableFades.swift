import CoreGraphics
import Foundation

/// A wide table's sideways scroll: a fade at the edge that has more. iPhone draws the card's
/// colour over the cut; the Mac masks the table.
enum TableFades {
    static let rightFadeWidth: CGFloat = 32
    /// The left fade matches the right one, mirrored, from the card's left edge.
    static let leftFadeWidth: CGFloat = 32
    /// The fade is solid card colour from this share of its width, at the cut edge.
    static let solidFrom: CGFloat = 0.58

    /// Which fades show, from injected sizes. The 1 pt slack is today's scroll-edge test.
    static func fades(offset: CGFloat, content: CGFloat, container: CGFloat) -> (left: Bool, right: Bool) {
        let left = offset > 1
        let right = offset <= 1 || content - offset - container > 1
        return (left, right)
    }

    /// The Mac's fade, past the inset so a cut in a gap still shows.
    static func macFadeWidth(inset: CGFloat) -> CGFloat {
        inset + 36
    }
}
