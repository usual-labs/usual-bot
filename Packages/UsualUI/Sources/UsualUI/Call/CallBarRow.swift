import SwiftUI

/// The call bar's row: the avatar, the voice's dots and the buttons, in the width it's offered and
/// never more. A bar that asked for more widened the conversation under it on a phone, so the chat
/// re-wrapped when a call started and ended. What gives way, in order:
/// 1. The dots, down to three: the oldest go first (`NewestDots`).
/// 2. The gaps and the side padding, down to `tight`.
/// 3. The avatar, which the chat's name above already says; the dots get its room back.
/// The buttons keep their size and all of them stay. Narrower still, they reach past the bar's
/// ends, and the pane's guard (`paneBar`) clips them rather than widen the chat.
struct CallBarRow: Layout {
    struct Spacing: Equatable {
        var leading: CGFloat
        var trailing: CGFloat
        var gap: CGFloat

        func scaled(towards tight: Spacing, by fraction: CGFloat) -> Spacing {
            func step(_ from: CGFloat, _ to: CGFloat) -> CGFloat { from - (from - to) * fraction }
            return Spacing(
                leading: step(leading, tight.leading), trailing: step(trailing, tight.trailing),
                gap: step(gap, tight.gap))
        }
    }

    /// How a row of a given width is laid out.
    struct Plan: Equatable {
        var spacing: Spacing
        var showsAvatar: Bool
        /// The room the dots get.
        var dots: CGFloat
    }

    let roomy: Spacing
    static let tight = Spacing(leading: 8, trailing: 6, gap: 4)
    /// Three dots (`VoiceDots`): fewer than that no longer reads as a voice.
    static let fewestDots: CGFloat = 3 * 4 + 2 * 4

    /// `avatar`, `dots` and `buttons` are their own widths; `width` is the room offered, `nil`
    /// for the row's ideal.
    static func plan(
        width: CGFloat?, avatar: CGFloat, dots: CGFloat, buttons: [CGFloat], roomy: Spacing
    ) -> Plan {
        let buttonsWidth = buttons.reduce(0, +)
        func fixed(_ spacing: Spacing, avatar shown: Bool) -> CGFloat {
            let gaps = CGFloat(buttons.count + (shown ? 1 : 0))
            return spacing.leading + spacing.trailing + buttonsWidth + gaps * spacing.gap + (shown ? avatar : 0)
        }
        guard let width else { return Plan(spacing: roomy, showsAvatar: true, dots: dots) }
        let roomyFixed = fixed(roomy, avatar: true)
        if width - roomyFixed >= min(dots, fewestDots) {
            return Plan(spacing: roomy, showsAvatar: true, dots: min(dots, width - roomyFixed))
        }
        let tightFixed = fixed(tight, avatar: true)
        if width - tightFixed >= fewestDots {
            let fraction = (roomyFixed + fewestDots - width) / (roomyFixed - tightFixed)
            return Plan(spacing: roomy.scaled(towards: tight, by: fraction), showsAvatar: true, dots: fewestDots)
        }
        return Plan(spacing: tight, showsAvatar: false, dots: max(0, min(dots, width - fixed(tight, avatar: false))))
    }

    /// Subviews: the avatar, the dots, then the buttons.
    private func plan(_ proposal: ProposedViewSize, _ subviews: Subviews) -> Plan {
        let widths = subviews.map { $0.sizeThatFits(.unspecified).width }
        return Self.plan(
            width: proposal.width, avatar: widths[0], dots: widths[1], buttons: Array(widths.dropFirst(2)),
            roomy: roomy)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let plan = plan(proposal, subviews)
        let height = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        guard let width = proposal.width else {
            let widths = subviews.map { $0.sizeThatFits(.unspecified).width }
            let gaps = CGFloat(subviews.count - 1) * plan.spacing.gap
            return CGSize(
                width: plan.spacing.leading + plan.spacing.trailing + widths.reduce(0, +) + gaps, height: height)
        }
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let plan = plan(ProposedViewSize(width: bounds.width, height: proposal.height), subviews)
        var x = bounds.minX + plan.spacing.leading
        func place(_ subview: LayoutSubview, width: CGFloat?) {
            let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
            subview.place(
                at: CGPoint(x: x, y: bounds.midY), anchor: .leading,
                proposal: ProposedViewSize(width: size.width, height: size.height))
            x += size.width + plan.spacing.gap
        }
        if plan.showsAvatar {
            place(subviews[0], width: nil)
        } else {
            // Out of sight: it takes no room and draws nothing (`hidesWhenSqueezed`).
            subviews[0].place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: .zero)
        }
        place(subviews[1], width: plan.dots)
        // The dots' slot is all the room left; they sit at its leading end.
        x = bounds.maxX - plan.spacing.trailing
        for button in subviews.dropFirst(2).reversed() {
            let size = button.sizeThatFits(.unspecified)
            x -= size.width
            button.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(size))
            x -= plan.spacing.gap
        }
    }
}

/// Dots side by side, as many whole ones as fit: the last (newest) ones. The others are laid out
/// before the leading edge, for the caller to clip.
struct NewestDots: Layout {
    let spacing: CGFloat

    private func fitting(_ widths: [CGFloat], in width: CGFloat?) -> Int {
        guard let width else { return widths.count }
        var used: CGFloat = 0
        var count = 0
        for dot in widths.reversed() {
            let next = used + (count > 0 ? spacing : 0) + dot
            if next > width + 0.5 { break }
            used = next
            count += 1
        }
        return count
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
        let shown = sizes.suffix(fitting(sizes.map(\.width), in: proposal.width))
        let width = shown.map(\.width).reduce(0, +) + CGFloat(max(0, shown.count - 1)) * spacing
        return CGSize(width: width, height: sizes.map(\.height).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.maxX
        for subview in subviews.reversed() {
            let size = subview.sizeThatFits(.unspecified)
            x -= size.width
            subview.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(size))
            x -= spacing
        }
    }
}

extension View {
    /// Draws nothing when given no room (the call bar's avatar on a squeezed row), and is its own
    /// size otherwise.
    func hidesWhenSqueezed() -> some View {
        frame(minWidth: 0, minHeight: 0, alignment: .leading).clipped()
    }
}
