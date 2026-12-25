#if os(macOS)
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// `railFooterGap` is the space between Expand and Needs You in the rail: 8 pt between
    /// the drawn circles, with no glass overflow past either frame. The gap grows with the zoom.
    @MainActor
    struct RailFooterSpacingTests {
        @Test func theRailGapKeepsTheDrawnCirclesApart() {
            #expect(SidebarFooter.railFooterGap == 8)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .large) == 8)
        }

        @Test func theRailGapGrowsWithTheZoom() {
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xSmall) == 6)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxLarge) == 10)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxxLarge) == 12)
        }
    }
#endif
