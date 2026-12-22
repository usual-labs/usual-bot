import HermesKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

/// A Bot's avatar as a PNG, drawn as the app draws it (`AgentAvatar`): its picture, its character
/// or Hermes's mark. For what can't draw it itself: the widgets, which read it from the App Group
/// folder (`GlanceStore.writePicture`), and the share sheet's suggestions (`SuggestionPictures`).
public enum AvatarSnapshot {
    /// What the drawing comes from: the same look draws the same picture.
    public struct Look: Equatable, Sendable {
        let picture: Data?
        let tint: String
        let isMainBot: Bool
    }

    /// Drawn this many points wide at 3×, larger than a widget shows it.
    static let points: CGFloat = 44

    @MainActor public static func look(of contact: Contact, pictures: BotPictures) -> Look {
        Look(picture: pictures.data(for: contact.id), tint: contact.tintHex, isMainBot: contact.isMainBot)
    }

    @MainActor public static func png(of contact: Contact, pictures: BotPictures, dark: Bool) -> Data? {
        png(of: contact, pictures: pictures, dark: dark, points: points)
    }

    @MainActor static func png(of contact: Contact, pictures: BotPictures, dark: Bool, points: CGFloat) -> Data? {
        render(AgentAvatar(contact: contact, size: points, showsStatus: false), pictures: pictures, dark: dark)
    }

    /// A room's picture: its first two members, as the chat list draws it, small enough to fit
    /// the circle the system crops it to. Drawn full size, each member runs 13% past that circle.
    @MainActor static func png(ofRoom members: [Contact], pictures: BotPictures, dark: Bool, points: CGFloat) -> Data? {
        guard !members.isEmpty else { return nil }
        let room = RoomAvatar(members: members, size: points * 0.875).padding(points * 0.0625)
        return render(room, pictures: pictures, dark: dark)
    }

    @MainActor private static func render(_ content: some View, pictures: BotPictures, dark: Bool) -> Data? {
        let view =
            content
            .environment(\.botPictures, pictures)
            .environment(\.colorScheme, dark ? .dark : .light)
            // At actual size, whatever the Mac's zoom or the text size.
            .environment(\.dynamicTypeSize, .large)
        let renderer = ImageRenderer(content: view)
        renderer.scale = 3
        guard let image = renderer.cgImage else { return nil }
        let data = NSMutableData()
        guard let file = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
            return nil
        }
        CGImageDestinationAddImage(file, image, nil)
        return CGImageDestinationFinalize(file) ? data as Data : nil
    }
}
