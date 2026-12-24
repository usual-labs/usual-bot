import Foundation

/// The microphone and Apple's speech recogniser, which a test must never reach: asking for them
/// puts up a system prompt in the name of whatever app ran the tests (T3 Code, Xcode, Terminal),
/// and the test then waits on it. Every way in passes through `reach`, which stops a test at once
/// and says what to give it instead. Debug only: tests build Debug, and a shipped app has no path
/// from a press on the microphone to a crash.
enum RealHardware {
    #if DEBUG
        /// Running tests, under `swift test` or `xcodebuild test`: both load XCTest, Swift
        /// Testing's runs too (the test bundle isn't among `Bundle.allBundles` there), and the app
        /// never does.
        static let isUnderTest =
            NSClassFromString("XCTestCase") != nil
            || ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
    #endif

    static func reach(_ what: String) {
        #if DEBUG
            guard isUnderTest else { return }
            fatalError(
                "A test reached the real \(what). Give it a fake instead: a call engine through "
                    + "CallSession.hooks.engine or CallTray(contact:engine:end:now:), and Dictation a "
                    + "fake permission check. The real one would put up a system prompt and wait on it.")
        #endif
    }
}
