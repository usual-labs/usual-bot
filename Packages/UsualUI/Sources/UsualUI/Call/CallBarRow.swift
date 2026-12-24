import SwiftUI

/// The call bar's row: the avatar, the voice's dots and the buttons, in the width it's offered and
/// never more. A bar that asked for more widened the conversation under it on a phone, so the chat
/// re-wrapped when a call started and ended. What gives way, in order:
/// 1. The dots, down to three: the oldest go first (`NewestDots`).
/// 2. The gaps and the side padding, down to `tight`.
/// 3. The avatar, which the chat's name above already says; the dots get its room back.
/// The buttons and the pill (the Mac tray's timer) keep their size and all of them stay. Narrower
/// still, they reach past the bar's ends, and the pane's guard (`paneBar`) clips them rather than
/// widen the chat.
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
    }

    let roomy: Spacing
    static let tight = Spacing(leading: 8, trailing: 6, gap: 4)
    /// Three dots (`VoiceDots`): fewer than that no longer reads as a voice.
    static let fewestDots: CGFloat = 3 * 4 + 2 * 4

    /// `avatar`, `dots`, `pill` and `buttons` are their own widths (`pill` `nil` without one);
    /// `width` is the room offered, `nil` for the row's ideal, which is the compact row: fewest dots.
    static func plan(
        width: CGFloat?, avatar: CGFloat, dots: CGFloat, pill: CGFloat? = nil, buttons: [CGFloat], roomy: Spacing
    ) -> Plan {
        func fixed(_ spacing: Spacing, avatar shown: Bool) -> CGFloat {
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
        return Plan(spacing: tight, showsAvatar: false, dots: max(0, min(dots, width - fixed(tight, avatar: false))))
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
    }

    private func plan(_ width: CGFloat?, _ children: Children) -> Plan {
        Self.plan(
            width: width, avatar: children.width(children.avatar), dots: children.width(children.dots),
            pill: children.pill.map { children.width($0) }, buttons: children.buttons.map(children.width), roomy: roomy)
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
            // Out of sight: it takes no room and draws nothing (`hidesWhenSqueezed`). The avatar is
            // hidden from VoiceOver whatever its size (`AgentAvatar`).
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
            let size = pill.sizeThatFits(.unspecified)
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
