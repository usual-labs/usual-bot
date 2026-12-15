import HermesKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

/// A Bot's avatar as a PNG, drawn as the app draws it (`AgentAvatar`): its picture, its character
/// or Hermes's mark. For what can't draw it itself, the widgets and the reply Live Activity, which
/// read it from the App Group folder (`GlanceStore.writePicture`).
public enum AvatarSnapshot {
    /// What the drawing comes from: the same look draws the same picture.
    public struct Look: Equatable, Sendable {
        let picture: Data?
        let tint: String
        let isMainBot: Bool
    }

    /// Drawn this many points wide at 3×: the Live Activity's largest is 40.
    static let points: CGFloat = 44

    @MainActor public static func look(of contact: Contact, pictures: BotPictures) -> Look {
        Look(picture: pictures.data(for: contact.id), tint: contact.tintHex, isMainBot: contact.isMainBot)
    }

    @MainActor public static func png(of contact: Contact, pictures: BotPictures, dark: Bool) -> Data? {
        let avatar = AgentAvatar(contact: contact, size: points, showsStatus: false)
            .environment(\.botPictures, pictures)
            .environment(\.colorScheme, dark ? .dark : .light)
            // At actual size, whatever the Mac's zoom or the text size.
            .environment(\.dynamicTypeSize, .large)
        let renderer = ImageRenderer(content: avatar)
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
