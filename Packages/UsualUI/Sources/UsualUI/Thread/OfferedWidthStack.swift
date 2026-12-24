import SwiftUI

/// iPhone's conversation rows at the accessibility text sizes: one under the next from the leading
/// edge, as `VStack(alignment: .leading)` lays them, but as wide as offered even when a row is
/// wider. A `VStack` is as wide as its widest row and places every row at that width, so one row
/// that couldn't wrap widened every message past the screen's edge and their words ran off it.
/// Here such a row runs past the trailing edge alone, as on the Mac (`WholePixelStack`).
///
/// At the other sizes the rows keep `VStackLayout` (`rows(accessibility:spacing:)`), so nothing
/// there moves; one `AnyLayout` for both keeps each row's view as the text size changes.
struct OfferedWidthStack: Layout {
    var spacing: CGFloat

    static func rows(accessibility: Bool, spacing: CGFloat) -> AnyLayout {
        accessibility
            ? AnyLayout(OfferedWidthStack(spacing: spacing))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: spacing))
    }

    /// Each row's size at the width last asked for, from sizing to placing: a pass asks the size
    /// and then places the rows at that width, and a long chat has many rows. Placing empties it,
    /// so a row that grew since (a reply coming in) is measured again in the next pass.
    struct Cache {
        var width: CGFloat?
        var sizes: [CGSize] = []
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }

    func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = Cache() }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        let sizes = Self.sizes(of: subviews, width: proposal.width, cache: &cache)
        let gaps = spacing * CGFloat(max(0, subviews.count - 1))
        // No width or an endless one, which the conversation's vertical scroll view never
        // offers: the widest row's, as a `VStack`'s.
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? sizes.map(\.width).max() ?? 0
        return CGSize(width: width, height: sizes.map(\.height).reduce(0, +) + gaps)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        var y = bounds.minY
        for (subview, size) in zip(subviews, Self.sizes(of: subviews, width: bounds.width, cache: &cache)) {
            subview.place(
                at: CGPoint(x: bounds.minX, y: y), anchor: .topLeading,
                proposal: ProposedViewSize(width: bounds.width, height: size.height))
            y += size.height + spacing
        }
        cache = Cache()
    }

    private static func sizes(of subviews: Subviews, width: CGFloat?, cache: inout Cache) -> [CGSize] {
        if cache.width != width || cache.sizes.count != subviews.count {
            cache.width = width
            cache.sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
        }
        return cache.sizes
    }
}
