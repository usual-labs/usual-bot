#if os(macOS)
    import CoreGraphics
    import Testing

    @testable import UsualUI

    @MainActor struct KnobRevealTests {
        @Test func overlayShowsWhileScrollingAndHidesWhenIdle() {
            #expect(
                KnobReveal.shows(
                    style: .overlay, overflowing: true, focused: true, scrolling: true, flashing: false, idle: false))
            #expect(
                !KnobReveal.shows(
                    style: .overlay, overflowing: true, focused: true, scrolling: false, flashing: false, idle: true))
        }

        @Test func overlayFlashesWhenTheTextFirstOverflows() {
            #expect(
                KnobReveal.shows(
                    style: .overlay, overflowing: true, focused: true, scrolling: false, flashing: true, idle: false))
        }

        @Test func legacyStaysWhileTheTextOverflows() {
            #expect(
                KnobReveal.shows(
                    style: .legacy, overflowing: true, focused: true, scrolling: false, flashing: false, idle: true))
            #expect(
                !KnobReveal.shows(
                    style: .legacy, overflowing: false, focused: true, scrolling: false, flashing: false, idle: true))
        }

        @Test func unfocusedNeverShows() {
            #expect(
                !KnobReveal.shows(
                    style: .legacy, overflowing: true, focused: false, scrolling: true, flashing: true, idle: false))
        }

        @Test func defaultScrollKnobKeepsTodaysWidths() {
            // The conversation, the sidebar and the Reply popover pass none of the new parameters.
            let knob = ScrollKnob(model: ScrollKnobModel(), scroll: { _ in }, dragging: { _ in })
            #expect(knob.restWidth == 5)
            #expect(knob.activeWidth == 8)
            #expect(knob.idleOpacity == 0.06)
            #expect(knob.activeOpacity == 0.25)
            #expect(knob.trailingInset == 1)
            #expect(knob.trackMargin == 4)
        }

        @Test func theBoxKnobIsThreePointsAndSitsThreePointsIn() {
            #expect(FieldKnobStyle.restWidth == 3)
            #expect(FieldKnobStyle.activeWidth == 6)
            #expect(FieldKnobStyle.trailingInset == 3)
            #expect(FieldKnobStyle.boxOutset == 22)
            #expect(FieldKnobStyle.idleOpacity == 0.45)
            #expect(FieldKnobStyle.activeOpacity == 0.80)
        }
    }
#endif
