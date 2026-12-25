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
    /// Whether a reply's tables keep to its bubbles: a card no wider than a bubble, and one width
    /// for the reply's bubbles and cards (`ReplyParts`). A value the layout reads, so tests on the
    /// Mac can lay out iPhone's rule too.
    @Entry var tablesMatchBubbles = SplitReply.tablesMatchBubbles
}

extension SplitReply {
    /// The Mac only (the developer's call, December 2026). On the Mac chat a reply and its tables
    /// take the column's width. On iPhone a bubble is the screen less 44 pt, and a card that narrow
    /// broke its columns' words ("Cos…", "productio / n"), so iPhone keeps the rule it had: a card
    /// at least a bubble's 560 pt, the row's whole width on a phone, its bubbles each as wide as
    /// their words. iPhone is to be decided apart, with pictures. The ⌥Space panel keeps bubbles.
    #if os(macOS)
        nonisolated static let tablesMatchBubbles = true
    #else
        nonisolated static let tablesMatchBubbles = false
    #endif

    /// How a split reply stacks its parts: one width for them all (`ReplyParts`), or iPhone's,
    /// each its own, one under the next.
    static func parts(_ matchesBubbles: Bool) -> AnyLayout {
        matchesBubbles ? AnyLayout(ReplyParts()) : AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
    }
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

#if DEBUG
    extension EnvironmentValues {
        /// Tests only: where a split reply's parts land, by the reply's text and the part's place.
        /// The app never sets it, so its replies are laid out with nothing extra.
        @Entry var replyPartFrames: (@MainActor (String, Int, CGRect) -> Void)? = nil
    }
#endif

/// Tells tests where a split reply's part lands (`replyPartFrames`); nothing in the app.
struct ReplyPartFrame: ViewModifier {
    let text: String
    let index: Int
    #if DEBUG
        @Environment(\.replyPartFrames) private var record
    #endif

    func body(content: Content) -> some View {
        #if DEBUG
            if let record {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    record(text, index, $0)
                }
            } else {
                content
            }
        #else
            content
        #endif
    }
}
