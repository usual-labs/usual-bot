import SwiftUI

/// The call tray's row: the avatar, the voice's dots and the buttons, in the width it's offered and
/// never more. A bar that asked for more widened the conversation under it on a phone, so the chat
/// re-wrapped when a call started and ended. What gives way, in order:
/// 1. The dots, down to three: the oldest go first (`TrayVoice`).
/// 2. The gaps and the side padding, down to `tight`.
/// 3. The avatar, which the chat's name above already says; the dots get its room back.
/// 4. The pill (the tray's timer), down to its digits (`TrayTimer`).
/// The buttons keep their size and all of them stay. Narrower still, they reach past the row's
/// ends, and the row still asks only the width it's offered, so neither the box nor the chat widens.
struct CallBarRow: Layout {
    struct Spacing: Equatable {
        var leading: CGFloat
        var trailing: CGFloat
        var gap: CGFloat
        /// Between the pill and the buttons and between buttons, when it isn't `gap`.
        var buttonGap: CGFloat? = nil

        var betweenButtons: CGFloat { buttonGap ?? gap }

        func scaled(towards tight: Spacing, by fraction: CGFloat) -> Spacing {
            func step(_ from: CGFloat, _ to: CGFloat) -> CGFloat { from - (from - to) * fraction }
            return Spacing(
                leading: step(leading, tight.leading), trailing: step(trailing, tight.trailing),
                gap: step(gap, tight.gap), buttonGap: buttonGap.map { step($0, min($0, tight.gap)) })
        }

        /// Everything but the dots: the sides, the gaps, the avatar if `avatar` is shown, the pill
        /// and the buttons.
        func fixed(avatar: CGFloat?, pill: CGFloat?, buttons: [CGFloat]) -> CGFloat {
            let between = CGFloat(max(0, buttons.count - 1)) * betweenButtons
            return leading + trailing + (avatar.map { $0 + gap } ?? 0) + (pill.map { $0 + betweenButtons } ?? 0)
                + (buttons.isEmpty ? 0 : gap) + buttons.reduce(0, +) + between
        }
    }

    /// How a row of a given width is laid out.
    struct Plan: Equatable {
        var spacing: Spacing
        var showsAvatar: Bool
        /// The room the dots get.
        var dots: CGFloat
        /// The pill is down to its compact width.
        var compactPill = false
    }

    let roomy: Spacing
    var tight = Self.tight
    static let tight = Spacing(leading: 8, trailing: 6, gap: 4)
    /// Three dots (`TrayVoice`): fewer than that no longer reads as a voice.
    static let fewestDots: CGFloat = 3 * 4 + 2 * 4

    /// `avatar`, `dots`, `pill` and `buttons` are their own widths (`pill` `nil` without one, and
    /// `compactPill` the pill's narrowest, `nil` if it has none); `width` is the room offered, `nil`
    /// for the row's ideal, which is the compact row: fewest dots.
    static func plan(
        width: CGFloat?, avatar: CGFloat, dots: CGFloat, pill: CGFloat? = nil, compactPill: CGFloat? = nil,
        buttons: [CGFloat], roomy: Spacing, tight: Spacing = Self.tight
    ) -> Plan {
        func fixed(_ spacing: Spacing, avatar shown: Bool, pill: CGFloat? = pill) -> CGFloat {
            spacing.fixed(avatar: shown ? avatar : nil, pill: pill, buttons: buttons)
        }
        guard let width else { return Plan(spacing: roomy, showsAvatar: true, dots: min(dots, fewestDots)) }
        let roomyFixed = fixed(roomy, avatar: true)
        if width - roomyFixed >= min(dots, fewestDots) {
            return Plan(spacing: roomy, showsAvatar: true, dots: min(dots, width - roomyFixed))
        }
        let tightFixed = fixed(tight, avatar: true)
        if width - tightFixed >= fewestDots {
            let fraction = (roomyFixed + fewestDots - width) / (roomyFixed - tightFixed)
            return Plan(spacing: roomy.scaled(towards: tight, by: fraction), showsAvatar: true, dots: fewestDots)
        }
        let bare = width - fixed(tight, avatar: false)
        guard let compactPill, bare < fewestDots else {
            return Plan(spacing: tight, showsAvatar: false, dots: max(0, min(dots, bare)))
        }
        let compact = width - fixed(tight, avatar: false, pill: compactPill)
        return Plan(spacing: tight, showsAvatar: false, dots: max(0, min(dots, compact)), compactPill: true)
    }

    /// What a child is to the row (`callBarRole`). By role, not by position: a child added
    /// without one isn't laid out as a button by accident, it's an assertion (and draws nothing).
    enum Role {
        case avatar, dots, button
        /// Between the dots and the buttons, whole whatever the width: the Mac tray's timer.
        case pill
    }

    private struct Children {
        var avatar: LayoutSubview?
        var dots: LayoutSubview?
        var pill: LayoutSubview?
        var buttons: [LayoutSubview] = []
        var unknown: [LayoutSubview] = []

        init(_ subviews: Subviews) {
            for subview in subviews {
                switch subview[RoleKey.self] {
                case .avatar: avatar = subview
                case .dots: dots = subview
                case .button: buttons.append(subview)
                case .pill: pill = subview
                case nil: unknown.append(subview)
                }
            }
            assert(unknown.isEmpty, "A call bar row's child has no callBarRole")
        }

        func width(_ subview: LayoutSubview?) -> CGFloat { subview?.sizeThatFits(.unspecified).width ?? 0 }
        /// The pill offered nothing: its narrowest.
        var compactPill: CGFloat? { pill?.sizeThatFits(ProposedViewSize(width: 0, height: nil)).width }
    }

    private func plan(_ width: CGFloat?, _ children: Children) -> Plan {
        let pill = children.pill.map { children.width($0) }
        let compact = children.compactPill.flatMap { $0 < (pill ?? 0) ? $0 : nil }
        return Self.plan(
            width: width, avatar: children.width(children.avatar), dots: children.width(children.dots),
            pill: pill, compactPill: compact, buttons: children.buttons.map(children.width), roomy: roomy,
            tight: tight)
    }

    /// Offered no width, it says the compact row, fewest dots: a container asking for the ideal
    /// is never told more than a 320 pt iPhone has room for.
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let children = Children(subviews)
        let height = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        if let width = proposal.width { return CGSize(width: width, height: height) }
        let plan = plan(nil, children)
        let fixed = plan.spacing.fixed(
            avatar: children.width(children.avatar), pill: children.pill.map { children.width($0) },
            buttons: children.buttons.map(children.width))
        return CGSize(width: fixed + plan.dots, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let children = Children(subviews)
        let plan = plan(bounds.width, children)
        let hidden = CGPoint(x: bounds.minX, y: bounds.midY)
        for subview in children.unknown { subview.place(at: hidden, anchor: .leading, proposal: .zero) }
        var x = bounds.minX + plan.spacing.leading
        func place(_ subview: LayoutSubview?, width: CGFloat?) {
            guard let subview else { return }
            let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
            subview.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(size))
            x += size.width + plan.spacing.gap
        }
        if plan.showsAvatar {
            place(children.avatar, width: nil)
        } else {
            // Out of sight: it takes no room, draws nothing and leaves the accessibility tree
            // (`hidesWhenSqueezed`).
            children.avatar?.place(at: hidden, anchor: .leading, proposal: .zero)
        }
        // The dots' slot is all the room up to the buttons; they sit at its leading end.
        place(children.dots, width: plan.dots)
        x = bounds.maxX - plan.spacing.trailing
        for button in children.buttons.reversed() {
            let size = button.sizeThatFits(.unspecified)
            x -= size.width
            button.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(size))
            x -= plan.spacing.betweenButtons
        }
        if let pill = children.pill {
            let size = pill.sizeThatFits(plan.compactPill ? ProposedViewSize(width: 0, height: nil) : .unspecified)
            x -= size.width
            pill.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(size))
        }
    }

    fileprivate struct RoleKey: LayoutValueKey {
        static let defaultValue: Role? = nil
    }
}

extension View {
    /// What this child is to a `CallBarRow`.
    func callBarRole(_ role: CallBarRow.Role) -> some View {
        layoutValue(key: CallBarRow.RoleKey.self, value: role)
    }
}

extension View {
    /// Draws nothing when given no room (the tray's avatar on a squeezed row), and is its own
    /// size otherwise. Squeezed, it's hidden too, not only clipped to nothing: clipped, its full
    /// size stayed in iPhone's accessibility tree over the dots beside it. Hidden, it keeps its
    /// size, which the row reads to decide whether there's room for it.
    func hidesWhenSqueezed() -> some View {
        modifier(HidesWhenSqueezed())
    }
}

private struct HidesWhenSqueezed: ViewModifier {
    @State private var squeezed = false

    func body(content: Content) -> some View {
        Group {
            if squeezed { content.hidden() } else { content }
        }
        .frame(minWidth: 0, minHeight: 0, alignment: .leading)
        .clipped()
        .onGeometryChange(for: Bool.self) {
            $0.size.width < 0.5
        } action: {
            squeezed = $0
        }
    }
}
