#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    /// The side panel's slide starts a frame back, so a frame must be some time.
    @MainActor struct SlideClockFrameIntervalTests {
        @Test func aScreensOwnIntervalIsKept() {
            #expect(SlideClock.frameInterval(screen: 1.0 / 120) == 1.0 / 120)
            #expect(SlideClock.frameInterval(screen: 1.0 / 60) == 1.0 / 60)
        }

        @Test(arguments: [nil, 0, -1, .infinity, .nan, 2] as [Double?])
        func noneOrNonsenseIsSixtyHertz(interval: Double?) {
            #expect(SlideClock.frameInterval(screen: interval) == 1.0 / 60)
        }
    }
#endif
