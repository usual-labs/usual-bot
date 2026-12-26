import UsualUI

#if os(iOS)
    import UIKit
#elseif os(macOS)
    import AppKit
#endif

/// Light or dark for a Bot's picture handed to the system: Settings › Theme first, else the
/// device's appearance. The notification extension reads the word the app writes beside the
/// pictures (`GlanceStore.writePictureAppearance`).
@MainActor
enum SystemPictureAppearance {
    static var isDark: Bool {
        #if os(iOS)
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let phoneIsDark = scenes.first?.traitCollection.userInterfaceStyle == .dark
            return SuggestionPictures.isDark(phoneIsDark: phoneIsDark)
        #else
            let systemIsDark =
                NSApplication.shared.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            return SuggestionPictures.isDark(phoneIsDark: systemIsDark)
        #endif
    }
}
