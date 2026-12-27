import AppKit
import Foundation

/// The folder the app and its extensions share, an app group named after the signing team
/// (Desktop/scripts/package.mjs writes its name into each Info.plist). An extension has no other way
/// to hand the Electron app something: `Desktop/src/mac/incoming.ts` takes what the Share menu leaves
/// here, and `asks.ts` what Shortcuts asks.
enum SharedFolder {
    static var url: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualBotDesktopGroup") as? String, !group.isEmpty
        else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    struct Unavailable: LocalizedError {
        var errorDescription: String? {
            String(
                localized: "This copy of Usual Bot Desktop can’t take anything from other apps. Open the signed one.")
        }
    }

    /// Starts the app if it isn't running, and has it look. The link never says what was shared.
    /// Whether macOS opened it.
    @discardableResult
    @MainActor static func tellApp(bringForward: Bool) async -> Bool {
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = bringForward
        guard let url = URL(string: "usualbotdesktop://look") else { return false }
        return (try? await NSWorkspace.shared.open(url, configuration: configuration)) != nil
    }
}
