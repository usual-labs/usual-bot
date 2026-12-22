import HermesKit
import SwiftUI

/// The picture the share sheet's suggestions show for a Bot or room (`App/ShareSuggestions.swift`):
/// what the chat list shows for it, as a PNG. A Bot without a picture of its own gets its drawn
/// character; without one here the sheet shows a grey silhouette. Kept per chat and appearance and
/// drawn again only when its look changes, so most sends draw nothing; a drawing is a few
/// milliseconds.
@MainActor
public final class SuggestionPictures {
    /// The sheet's row of people shows each about 60 points wide; drawn 64 wide at 3×, 192 pixels.
    static let points: CGFloat = 64

    private struct Key: Equatable {
        let ids: [Contact.ID]
        let looks: [AvatarSnapshot.Look]
    }
    private struct Slot: Hashable {
        let id: Contact.ID
        let dark: Bool
    }
    private var drawn: [Slot: (key: Key, png: Data?)] = [:]
    /// How many pictures were drawn, for the tests.
    private(set) var draws = 0

    public init() {}

    /// `dark`: the appearance the chat list is drawn in now (`isDark(phoneIsDark:)`).
    public func png(for contact: Contact, in model: AppModel, dark: Bool) -> Data? {
        let byID = Dictionary(
            (model.sidebarContacts + model.hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return png(
            for: contact, members: ContactList.members(of: contact, in: byID), pictures: model.pictures,
            dark: dark)
    }

    /// The system shows one image in light and dark, so it's drawn as the chat list looked when
    /// the message went: the Bot you just messaged. Only a character's disc changes with the
    /// appearance (pastel in light, a deep shade of the Bot's colour in dark); a picture of its
    /// own and Hermes's mark are drawn in light, once, as they look the same in both.
    func png(for contact: Contact, members: [Contact], pictures: BotPictures, dark: Bool) -> Data? {
        let shown = contact.kind == .agent ? [contact] : Array(members.prefix(2))
        let looks = shown.map { AvatarSnapshot.look(of: $0, pictures: pictures) }
        let dark = dark && looks.contains { $0.picture == nil && !$0.isMainBot }
        let key = Key(ids: shown.map(\.id), looks: looks)
        let slot = Slot(id: contact.id, dark: dark)
        if let cached = drawn[slot], cached.key == key { return cached.png }
        let png =
            contact.kind == .agent
            ? AvatarSnapshot.png(of: contact, pictures: pictures, dark: dark, points: Self.points)
            : AvatarSnapshot.png(ofRoom: shown, pictures: pictures, dark: dark, points: Self.points)
        drawn[slot] = (key, png)
        draws += 1
        return png
    }

    /// Settings › Theme (`AppPreferences.appearanceKey`) as the windows apply it, with System
    /// following the phone's appearance, which the app reads (this package also builds into the
    /// share extension, which can't reach `UIApplication`).
    public static func isDark(phoneIsDark: Bool) -> Bool {
        isDark(theme: UserDefaults.standard.string(forKey: AppPreferences.appearanceKey), phoneIsDark: phoneIsDark)
    }

    static func isDark(theme: String?, phoneIsDark: Bool) -> Bool {
        switch theme {
        case "dark": true
        case "light": false
        default: phoneIsDark
        }
    }
}
