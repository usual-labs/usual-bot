import SwiftUI

// One reply, one right edge: a reply split around a table (`SplitReply`) gives its text bubbles
// and its table cards one width, the widest of their own, up to a bubble's widest (the developer's
// call, December 2026: a card ending past the text above it, or short of it, read as a mistake).
//
// It's worked out in the one layout pass, not measured and handed back through state, which would
// lay the reply out twice and show it unequal for a frame. A layout can't pass a width down,
// though, only propose one, and a bubble proposed a width still hugs its words. So the parts tell
// the two proposals apart: `ReplyParts` measures each part with no height proposed, which is its
// own width, then places each with its measured height proposed, and only then do a bubble
// (`fillsReplyWidth`) and a card's table (`TableLayout.fillsPlacedWidth`) take the whole width.
// Only inside a split reply (`stretchesToReplyWidth`): everywhere else they hug as they always did.

extension EnvironmentValues {
    /// Inside a reply split around a table: its bubbles and cards fill the width they're placed at.
    @Entry var stretchesToReplyWidth = false
}

/// A split reply's parts, one under the next, each as wide as the widest of them.
struct ReplyParts: Layout {
    struct Measured {
        let width: CGFloat
        /// What each part was proposed to be placed at, and the size it took.
        let proposals: [ProposedViewSize]
        let sizes: [CGSize]
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let measured = Self.measure(proposal.width, subviews)
        return CGSize(width: measured.width, height: measured.sizes.map(\.height).reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let measured = Self.measure(proposal.width ?? bounds.width, subviews)
        var y = bounds.minY
        for (index, subview) in subviews.enumerated() {
            subview.place(
                at: CGPoint(x: bounds.minX, y: y), anchor: .topLeading, proposal: measured.proposals[index])
            y += measured.sizes[index].height
        }
    }

    func explicitAlignment(
        of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
        cache: inout ()
    ) -> CGFloat? {
        let measured = Self.measure(proposal.width ?? bounds.width, subviews)
        var y = bounds.minY
        for (index, subview) in subviews.enumerated() {
            if let value = subview.dimensions(in: measured.proposals[index])[explicit: guide] { return y + value }
            y += measured.sizes[index].height
        }
        return nil
    }

    /// Each part at its own width (no height proposed), then all at the widest: a part as wide
    /// already takes the same size; a narrower one fills it. Its height is proposed back, which is
    /// what tells it to fill, and it never needs more than that.
    static func measure(_ width: CGFloat?, _ subviews: Subviews) -> Measured {
        let own = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
        let widest = own.map(\.width).max() ?? 0
        let proposals = own.map { ProposedViewSize(width: widest, height: $0.height) }
        let sizes = zip(subviews, proposals).map { $0.sizeThatFits($1) }
        return Measured(width: widest, proposals: proposals, sizes: sizes)
    }
}

extension View {
    /// A bubble's words and padding: in a split reply, as wide as it's placed (`ReplyParts`).
    func fillsReplyWidth() -> some View { modifier(FillsReplyWidthModifier()) }
}

private struct FillsReplyWidthModifier: ViewModifier {
    @Environment(\.stretchesToReplyWidth) private var stretches

    func body(content: Content) -> some View {
        if stretches {
            // What's inside is drawn as anywhere else: a bubble in it doesn't stretch.
            FillsPlacedWidth { content.environment(\.stretchesToReplyWidth, false) }
        } else {
            content
        }
    }
}

/// Its content's size when measured (no height proposed); placed, the whole width proposed, with
/// the content at its leading edge.
struct FillsPlacedWidth: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(proposal) ?? .zero
        guard Self.fills(proposal), let width = proposal.width else { return size }
        return CGSize(width: max(size.width, width), height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin, anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: proposal.height))
    }

    /// Placed by `ReplyParts`: a finite width and a height.
    static func fills(_ proposal: ProposedViewSize) -> Bool {
        guard let width = proposal.width, width.isFinite, proposal.height != nil else { return false }
        return true
    }
}
