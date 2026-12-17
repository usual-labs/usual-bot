import HermesKit
import SwiftUI

/// The message box's row of `+`, text and buttons. Expanded, it splits: the text takes the whole
/// width and the buttons move to a row of their own below it, where a `fill` view (dictation's
/// waveform) takes the space between the leading and trailing ones. One layout keeps each view's
/// identity, so the field keeps its focus and `+` its open picker as it changes.
struct ComposerLayout: Layout {
    var expanded: Bool
    var spacing: CGFloat = 8
    var rowSpacing: CGFloat = 4

    /// `fill` shows only expanded.
    enum Role { case leading, text, fill, trailing }
    struct RoleKey: LayoutValueKey { static let defaultValue = Role.text }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        frames(width: proposal.width ?? 320, subviews: subviews).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let layout = frames(width: bounds.width, subviews: subviews)
        for (subview, frame) in zip(subviews, layout.frames) {
            subview.place(
                at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                proposal: ProposedViewSize(frame.size))
        }
    }

    /// Each subview's frame, in subview order, and the size they fill.
    private func frames(width: CGFloat, subviews: Subviews) -> (frames: [CGRect], size: CGSize) {
        let roles = subviews.map { $0[RoleKey.self] }
        return frames(width: width, roles: roles, ideal: subviews.map { $0.sizeThatFits(.unspecified) }) {
            role, proposedWidth in
            guard let index = roles.firstIndex(of: role) else { return .zero }
            return subviews[index].sizeThatFits(ProposedViewSize(width: proposedWidth, height: nil))
        }
    }

    /// The same, from each subview's role, its ideal size, and its size at a given width.
    func frames(
        width: CGFloat, roles: [Role], ideal: [CGSize], fitting: (Role, CGFloat) -> CGSize
    ) -> (frames: [CGRect], size: CGSize) {
        let side = { (role: Role) in zip(roles, ideal).first { $0.0 == role }?.1 ?? .zero }
        let leading = side(.leading)
        let trailing = side(.trailing)
        let hasLeading = roles.contains(.leading)
        let inRow = roles.filter { $0 != .fill }.count
        let textWidth =
            expanded
            ? width
            : max(0, width - leading.width - trailing.width - spacing * CGFloat(inRow - 1))
        let text = fitting(.text, textWidth)
        if expanded {
            let fillX = hasLeading ? leading.width + spacing : 0
            let fillWidth = max(0, width - fillX - trailing.width - spacing)
            let fill = fitting(.fill, fillWidth)
            let row = max(leading.height, trailing.height, fill.height)
            let height = text.height + rowSpacing + row
            let frames = roles.map { role -> CGRect in
                switch role {
                case .text: CGRect(x: 0, y: 0, width: width, height: text.height)
                case .fill:
                    CGRect(x: fillX, y: height - (row + fill.height) / 2, width: fillWidth, height: fill.height)
                case .leading:
                    CGRect(origin: CGPoint(x: 0, y: height - (row + leading.height) / 2), size: leading)
                case .trailing:
                    CGRect(
                        origin: CGPoint(x: width - trailing.width, y: height - (row + trailing.height) / 2),
                        size: trailing)
                }
            }
            return (frames, CGSize(width: width, height: height))
        }
        // One row, its buttons on a shared bottom line. Text shorter than they are sits on their
        // centre line, not their bottom one; taller text sets the row's height and starts at its top.
        // A line's letters sit about half a point above the middle of their line, so the centred
        // offset rounds down the screen to a whole point: measured on the Mac at 100% and 110%, that
        // puts the tall letters within a quarter point of the `+`'s centre, where exact centring
        // left them half a point to a point high.
        let height = max(leading.height, text.height, trailing.height)
        let textY = min(((height - text.height) / 2).rounded(.up), height - text.height)
        let textX = hasLeading ? leading.width + spacing : 0
        let frames = roles.map { role -> CGRect in
            switch role {
            case .leading: CGRect(origin: CGPoint(x: 0, y: height - leading.height), size: leading)
            case .text: CGRect(x: textX, y: textY, width: textWidth, height: text.height)
            case .fill: .zero
            case .trailing:
                CGRect(
                    origin: CGPoint(x: width - trailing.width, y: height - trailing.height), size: trailing)
            }
        }
        return (frames, CGSize(width: width, height: height))
    }
}
