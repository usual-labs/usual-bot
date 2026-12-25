#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// Footer pop-ups keep `PopUpPanel`: 6 pt above and below the rows, unchanged by the call panel.
    @MainActor struct CallPopUpPanelTests {
        @Test func footerPopUpPanelKeepsItsVerticalPadding() {
            let host = NSHostingView(rootView: PopUpPanel { Color.clear.frame(width: 80, height: 40) })
            let size = host.fittingSize
            #expect(size.height == 52)
            #expect(size.width == 80)
        }
    }
#endif
