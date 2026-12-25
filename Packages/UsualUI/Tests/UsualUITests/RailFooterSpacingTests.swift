#if os(macOS)
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// `railFooterGap` is the space between Expand and Needs You in the rail. Each glass
    /// draws at its frame, so the same number is the gap between the drawn circles.
    /// The gap grows with the zoom.
    @MainActor
    struct RailFooterSpacingTests {
        @Test func theRailGapKeepsTheDrawnCirclesApart() {
            #expect(SidebarFooter.railFooterGap == 11)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .large) == 11)
        }

        @Test func theRailGapGrowsWithTheZoom() {
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xSmall) == 9)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxLarge) == 14)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxxLarge) == 17)
        }
    }
#endif
