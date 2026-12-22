import HermesKit
import SwiftUI

/// The picture the share sheet's suggestions show for a Bot or room (`App/ShareSuggestions.swift`):
/// what the chat list shows for it, as a PNG. A Bot without a picture of its own gets its drawn
/// character; without one here the sheet shows a grey silhouette. Kept per chat and drawn again
/// only when its look changes, so most sends draw nothing; a drawing is a few milliseconds.
@MainActor
public final class SuggestionPictures {
    /// The sheet's row of people shows each about 60 points wide; drawn 64 wide at 3×, 192 pixels.
    static let points: CGFloat = 64

    private struct Key: Equatable {
        let ids: [Contact.ID]
        let looks: [AvatarSnapshot.Look]
    }
    private var drawn: [Contact.ID: (key: Key, png: Data?)] = [:]

    public init() {}

    public func png(for contact: Contact, in model: AppModel) -> Data? {
        let byID = Dictionary(
            (model.sidebarContacts + model.hiddenBots).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return png(for: contact, members: ContactList.members(of: contact, in: byID), pictures: model.pictures)
    }

    /// Drawn in light appearance whatever the phone's: the system shows one image in both, and the
    /// light one is an opaque pastel disc (white for Hermes's mark) that keeps its edge on a dark
    /// sheet, where the dark one's near-black disc would melt into it. Only that disc changes with
    /// the appearance; the characters, the colours and pictures are the same in both.
    func png(for contact: Contact, members: [Contact], pictures: BotPictures) -> Data? {
        let shown = contact.kind == .agent ? [contact] : Array(members.prefix(2))
        let key = Key(ids: shown.map(\.id), looks: shown.map { AvatarSnapshot.look(of: $0, pictures: pictures) })
        if let cached = drawn[contact.id], cached.key == key { return cached.png }
        let png =
            contact.kind == .agent
            ? AvatarSnapshot.png(of: contact, pictures: pictures, dark: false, points: Self.points)
            : AvatarSnapshot.png(ofRoom: shown, pictures: pictures, dark: false, points: Self.points)
        drawn[contact.id] = (key, png)
        return png
    }
}
