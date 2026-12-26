import AVFoundation
import Foundation

#if os(iOS)
    import UIKit
#endif

/// iPhone: whether a call is off the screen (locked, or another app in front). The Mac never
/// treats a call as away this way: a Mac call still ends when the app goes to the background.
enum CallAway {
    #if DEBUG
        /// Tests set this. Production leaves it `nil`.
        nonisolated(unsafe) static var awayForTesting: Bool?
    #endif

    static var isAway: Bool {
        #if DEBUG
            if let awayForTesting { return awayForTesting }
        #endif
        #if os(iOS)
            return UIApplication.shared.applicationState != .active
        #else
            return false
        #endif
    }

    /// Shown in the tray when a call can't carry on while the phone is locked or the app is away.
    static var endedWhileLocked: String {
        String(localized: "The call ended: the microphone stopped while the phone was locked.")
    }

    /// Why `keepListening()` gave up: today's sentence on screen, the locked one while away.
    static func microphoneStopped() -> String {
        isAway ? endedWhileLocked : CallAudio.stopped
    }

    /// GPT-Live's page stopped answering. The locked wording only when the app was away then.
    static var stoppedResponding: String {
        String(localized: "The call stopped responding and was ended.")
    }

    static func pageStopped() -> String {
        isAway ? endedWhileLocked : stoppedResponding
    }
}

/// The iPhone audio session a call leaves behind. Tests replace `deactivate` and assert it ran.
enum CallAudioSession {
    #if DEBUG
        /// Tests set this; production leaves it `nil`.
        nonisolated(unsafe) static var deactivateForTesting: (() -> Void)?
    #endif

    static func deactivate() {
        #if DEBUG
            if let deactivateForTesting {
                deactivateForTesting()
                return
            }
        #endif
        #if os(iOS)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}
