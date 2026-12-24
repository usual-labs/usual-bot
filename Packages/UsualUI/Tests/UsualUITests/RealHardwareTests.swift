#if DEBUG
    import Testing

    @testable import UsualUI

    /// A test that reaches the real microphone or speech recogniser stops at once, with a message,
    /// instead of putting up a system prompt for whatever app ran the tests and waiting on it.
    struct RealHardwareTests {
        @Test func theTestsAreKnownToBeTests() {
            #expect(RealHardware.isUnderTest)
        }
    }
#endif
