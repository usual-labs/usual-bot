import SwiftUI

/// iPhone: how wide the name pill may be, between the back button and the bar's trailing buttons.
///
/// iOS sizes a `.principal` toolbar item at its ideal width and never narrower: a long name, or a
/// line with its time, ran under the back button and the trailing buttons, cut by them mid-letter,
/// with the time kept and the avatar hidden (December 2026, iOS 27.2). So the pill is offered at
/// most this width (`UpToWidth`), and its texts truncate and its time drops inside it.
///
/// Worked out from the chat's own width, read outside the toolbar: inside it, an item is told only
/// its own slot, and measuring the buttons there gave a 78 pt room. The toolbar item is the whole
/// room with the pill on its leading edge, so iOS puts it 6 pt after the back button in every state;
/// a pill as wide as its text was centred when it cleared both neighbours, and moved as it grew.
enum NamePillRoom {
    /// Measured on iOS 27.2's bar, ud-16pro (402 pt wide), from 3× Simulator stills: the back
    /// button's circle ends 60 pt in; the trailing buttons' glass is 51 pt with one button, 107 with
    /// two and 163 with three, and ends 16 pt from the right edge.
    static let backButtonEnd: CGFloat = 60
    static let trailingMargin: CGFloat = 16
    static let oneButtonGroup: CGFloat = 51
    static let eachMoreButton: CGFloat = 56
    /// Kept clear on each side of the pill.
    static let gap: CGFloat = 6
    /// Under this, the pill shows the avatar and the name only.
    static let lineNeeds: CGFloat = 90

    static func width(barWidth: CGFloat, trailingButtons: Int) -> CGFloat? {
        guard barWidth > 0 else { return nil }
        let group = trailingButtons > 0 ? oneButtonGroup + eachMoreButton * CGFloat(trailingButtons - 1) : 0
        let end = barWidth - trailingMargin - group
        return max(end - gap - (backButtonEnd + gap), 0)
    }
}

extension EnvironmentValues {
    /// iPhone: the widest the name pill may be (`NamePillRoom`); `nil` leaves it at its own width.
    @Entry var namePillRoom: CGFloat? = nil
}

/// The pill's trailing padding: its own 18 pt where the whole line fits, 8 pt once the pill is at
/// its room, so "In background" still fits whole beside three trailing buttons (it needs 159 pt
/// with 18, and the room is 151). The text keeps clear of the capsule's curve, about 2.4 pt in at
/// the line's height.
struct PillTrailing: Layout {
    let room: CGFloat?
    let roomy: CGFloat
    static let tight: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let content = subviews.first else { return .zero }
        let pad = padding(content)
        let size = content.sizeThatFits(inner(proposal, pad))
        return CGSize(width: size.width + pad, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let content = subviews.first else { return }
        let pad = padding(content)
        content.place(
            at: bounds.origin, proposal: ProposedViewSize(width: bounds.width - pad, height: bounds.height))
    }

    private func padding(_ content: LayoutSubview) -> CGFloat {
        guard let room else { return roomy }
        return content.sizeThatFits(.unspecified).width + roomy <= room ? roomy : Self.tight
    }

    private func inner(_ proposal: ProposedViewSize, _ pad: CGFloat) -> ProposedViewSize {
        ProposedViewSize(width: proposal.width.map { max($0 - pad, 0) }, height: proposal.height)
    }
}
