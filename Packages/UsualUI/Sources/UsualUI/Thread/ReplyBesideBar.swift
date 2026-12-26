#if os(macOS)
    import SwiftUI

    /// A reply and its hover bar on the Mac: the bar straight after the words, level with the last
    /// line, since a chat opens at a reply's end and a long one's middle can be out of sight. Every
    /// reply leaves the bar's room free at the column's right edge, whether the bar shows or not.
    ///
    /// In a chat too narrow for that (the Bot's profile open in a small window) the words would run
    /// three or four to a line, so there the bar goes under them, in the gap to what comes next.
    ///
    /// The bar's place needs only guides, so the reply is measured once, at one width.
    struct ReplyBesideBar: Layout {
        /// At actual size, as are the rest: room for three buttons and the time.
        static let barWidth: CGFloat = 164
        static let gap: CGFloat = 6
        /// The narrowest words get to make room beside them: about 27 letters a line.
        static let narrowest: CGFloat = 200
        /// One line of a reply, which the bar's middle is on.
        static let line: CGFloat = 18
        /// From a bar button's edge to its icon: under the words, the icon is on their edge.
        static let iconInset: CGFloat = 7

        /// Not where messages have no actions: the words take the whole width.
        let hasBar: Bool
        let zoom: DynamicTypeSize
        /// Where the words start: a room member's avatar is before them.
        let underInset: CGFloat

        /// What the bar takes from the reply's width, or `nil` where it goes under.
        static func room(in width: CGFloat, zoom: DynamicTypeSize) -> CGFloat? {
            let room = Theme.zoomed(barWidth, for: zoom) + gap
            return width - room >= Theme.zoomed(narrowest, for: zoom) ? room : nil
        }

        private func words(_ proposal: ProposedViewSize) -> (proposal: ProposedViewSize, room: CGFloat?) {
            guard hasBar, let width = proposal.width, let room = Self.room(in: width, zoom: zoom) else {
                return (proposal, nil)
            }
            return (ProposedViewSize(width: width - room, height: proposal.height), room)
        }

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let reply = subviews.first else { return .zero }
            let (words, room) = words(proposal)
            let size = reply.sizeThatFits(words)
            return CGSize(width: size.width + (room ?? 0), height: size.height)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let message = subviews.first else { return }
            let (words, room) = words(proposal)
            message.place(at: bounds.origin, proposal: words)
            guard subviews.count == 2 else { return }
            let reply = message.dimensions(in: words)
            if room != nil {
                let end = min(reply[HorizontalAlignment.wordsEnd], reply.width)
                let foot = reply[VerticalAlignment.wordsFoot] - Theme.zoomed(Self.line, for: zoom) / 2
                subviews[1].place(
                    at: CGPoint(x: bounds.minX + end + Self.gap, y: bounds.minY + foot), anchor: .leading,
                    proposal: .unspecified)
            } else {
                subviews[1].place(
                    at: CGPoint(
                        x: bounds.minX + underInset - Theme.zoomed(Self.iconInset, for: zoom),
                        y: bounds.minY + reply.height),
                    proposal: .unspecified)
            }
        }

        /// The reply's own guides: its first line, for the time a swipe shows.
        func explicitAlignment(
            of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
            cache: inout ()
        ) -> CGFloat? {
            subviews.first?.dimensions(in: words(proposal).proposal)[explicit: guide].map { bounds.minY + $0 }
        }
    }
#endif
