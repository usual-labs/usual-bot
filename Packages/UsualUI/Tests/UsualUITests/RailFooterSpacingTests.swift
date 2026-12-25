#if os(macOS)
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The rail covers Expand's glass overflow with a strip this tall, so the drawn
    /// circles sit 8 pt apart at actual size and the gap grows with the Mac's zoom.
    @MainActor
    struct RailFooterSpacingTests {
        @Test func theRailGapStripLeavesEightPointsBetweenTheCircles() {
            #expect(SidebarFooter.railGlassRim == 8)
            #expect(SidebarFooter.railFooterGap == 8)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .large) == 8)
        }

        @Test func theRailGapStripGrowsWithTheZoom() {
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xSmall) == 6)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxLarge) == 10)
            #expect(Theme.zoomed(SidebarFooter.railFooterGap, for: .xxxLarge) == 12)
        }
    }
#endif
