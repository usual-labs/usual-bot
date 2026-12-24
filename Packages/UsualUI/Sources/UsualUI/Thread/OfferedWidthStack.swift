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

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) }
        let gaps = spacing * CGFloat(max(0, subviews.count - 1))
        return CGSize(
            width: proposal.width ?? sizes.map(\.width).max() ?? 0, height: sizes.map(\.height).reduce(0, +) + gaps)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for subview in subviews {
            let height = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
            subview.place(
                at: CGPoint(x: bounds.minX, y: y), anchor: .topLeading,
                proposal: ProposedViewSize(width: bounds.width, height: height))
            y += height + spacing
        }
    }
}
