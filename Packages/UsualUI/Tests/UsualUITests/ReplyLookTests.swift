#if os(macOS)
    import Testing

    @testable import UsualUI

    /// The Mac chat draws a reply as plain text; the ⌥Space panel keeps bubbles.
    struct ReplyLookTests {
        @Test func theMacChatDrawsNoBubbleAndThePanelDoes() {
            #expect(!ReplyLook.drawsBubble(onGlass: false, matchesBubbles: true))
            #expect(ReplyLook.drawsBubble(onGlass: true, matchesBubbles: true))
            // iPhone's rule, laid out on the Mac in tests.
            #expect(ReplyLook.drawsBubble(onGlass: false, matchesBubbles: false))
        }
    }
#endif
