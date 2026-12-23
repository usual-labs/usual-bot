import Foundation

#if os(iOS)
    import UIKit
#endif

/// Whether this launch can read its preferences. Until an iPhone's first unlock since it started,
/// files kept "until first unlock" can't be opened, and `UserDefaults` reads every key as unset.
enum ProtectedPreferences {
    #if os(iOS)
        static let becameReadable = UIApplication.protectedDataDidBecomeAvailableNotification

        /// Asks the preferences file itself: `UsualBotApp.init` runs before `UIApplication.shared`
        /// is there to ask `isProtectedDataAvailable`. No file yet is nothing to read.
        static func readable() -> Bool {
            guard let id = Bundle.main.bundleIdentifier else { return true }
            let file = URL.libraryDirectory.appending(path: "Preferences/\(id).plist")
            let handle = open(file.path, O_RDONLY)
            guard handle < 0 else {
                close(handle)
                return true
            }
            return errno != EPERM
        }
    #else
        /// Never posted: a Mac's preferences are readable from launch.
        static let becameReadable = Notification.Name("UsualUI.ProtectedPreferences.becameReadable")
    #endif
}
