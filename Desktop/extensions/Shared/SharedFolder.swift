import AppKit
import Foundation

/// The folder the app and its extensions share, an app group named after the signing team
/// (Desktop/scripts/package.mjs writes its name into each Info.plist). An extension has no other way
/// to hand the Electron app something: `Desktop/src/mac/incoming.ts` takes what's left here.
enum SharedFolder {
    static var url: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualBotDesktopGroup") as? String, !group.isEmpty
        else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    /// What the app takes: `item.json`, written last, with the files beside it.
    private struct Item: Encodable {
        let from: String
        let text: String
        let files: [String]
        let bot: String?
    }

    struct Unavailable: LocalizedError {
        var errorDescription: String? {
            String(
                localized: "This copy of Usual Bot Desktop can’t take anything from other apps. Open the signed one.")
        }
    }

    /// A folder for one item, for its files to go in before `finish`.
    static func newItem() throws -> URL {
        guard let url else { throw Unavailable() }
        let folder = url.appending(path: "Incoming/\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    static func finish(_ folder: URL, from: String, text: String, files: [String] = [], bot: String? = nil) throws {
        let item = try JSONEncoder().encode(Item(from: from, text: text, files: files, bot: bot))
        try item.write(to: folder.appending(path: "item.json"), options: .atomic)
    }

    /// Starts the app if it isn't running, and has it look. The link never says what was shared.
    @MainActor static func tellApp(bringForward: Bool) async {
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = bringForward
        guard let url = URL(string: "usualbotdesktop://look") else { return }
        _ = try? await NSWorkspace.shared.open(url, configuration: configuration)
    }
}

/// What the Bots are doing, as the app last wrote it (`DesktopGlance` in Web/shared/desktopTrials.ts).
struct Glance: Decodable {
    struct Row: Decodable, Hashable {
        /// The chat's address in the app's page.
        let path: String
        let name: String
        let title: String

        var url: URL? { URL(string: "usualbotdesktop://open\(path)") }
    }

    let signedIn: Bool
    let online: Bool
    let waiting: [Row]
    let working: [Row]
    /// When, in seconds since 1970.
    let at: Double

    static func read() -> Glance? {
        guard let url = SharedFolder.url?.appending(path: "glance.json"), let data = try? Data(contentsOf: url)
        else { return nil }
        return try? JSONDecoder().decode(Glance.self, from: data)
    }
}
