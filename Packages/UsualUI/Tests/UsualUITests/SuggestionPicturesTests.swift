import CoreGraphics
import Foundation
import HermesKit
import ImageIO
import Testing

@testable import UsualUI

/// The share sheet's suggestions show each chat as the chat list does, never a grey silhouette.
@MainActor
struct SuggestionPicturesTests {
    private let forge = Contact(id: "forge", name: "Forge")
    private let scout = Contact(id: "scout", name: "Scout")
    private let hermes = Contact(id: "default", name: "Hermes")
    /// A 16 × 16 WebP, red on the left and blue on the right, as an upload may be.
    private let webp = Data(base64Encoded: "UklGRigAAABXRUJQVlA4TBwAAAAvD8ADAA8wMId5fsz//EcLxILJ/KW7M4jof+QC")!

    @Test func aBotWithADrawnCharacterGetsAPicture() throws {
        let png = try #require(
            SuggestionPictures().png(for: forge, members: [], pictures: BotPictures(pictures: [:]), dark: false))
        let pixels = try Pixels(png)
        // 64 points at 3×.
        #expect(pixels.width == 192 && pixels.height == 192)
        #expect(pixels.colours.count > 2)
        #expect(pixels.isOpaqueInTheMiddle)
    }

    @Test func hermesGetsItsMark() throws {
        let png = try #require(
            SuggestionPictures().png(for: hermes, members: [], pictures: BotPictures(pictures: [:]), dark: false))
        let pixels = try Pixels(png)
        #expect(pixels.width == 192)
        #expect(pixels.colours.count > 2)
    }

    @Test func anUploadedWebPComesOutAsAPNGOfThatPicture() throws {
        let pictures = BotPictures(pictures: ["forge": webp])
        let png = try #require(SuggestionPictures().png(for: forge, members: [], pictures: pictures, dark: false))
        #expect(png.prefix(4) == Data([0x89, 0x50, 0x4E, 0x47]))
        let pixels = try Pixels(png)
        #expect(pixels.width == 192)
        // The picture's own colours, not a character on the Bot's.
        #expect(pixels.isMostlyRed(x: 40, y: 96))
        #expect(pixels.isMostlyBlue(x: 152, y: 96))
    }

    @Test func aRoomGetsItsMembers() throws {
        let room = Contact(id: "room:r1", name: "Launch", kind: .room(memberIDs: ["forge", "scout"]))
        let png = try #require(
            SuggestionPictures().png(
                for: room, members: [forge, scout], pictures: BotPictures(pictures: [:]), dark: true))
        let pixels = try Pixels(png)
        #expect(pixels.width == 192)
        #expect(pixels.colours.count > 2)
    }

    @Test func aChangedLookIsDrawnAgain() throws {
        let suggestions = SuggestionPictures()
        let pictures = BotPictures(pictures: [:])
        let first = suggestions.png(for: forge, members: [], pictures: pictures, dark: false)
        #expect(suggestions.png(for: forge, members: [], pictures: pictures, dark: false) == first)
        var recoloured = forge
        recoloured.tint = "#FF0000"
        #expect(suggestions.png(for: recoloured, members: [], pictures: pictures, dark: false) != first)
    }

    /// Drawn as the chat list is at the moment of the send: a character's disc follows the
    /// appearance, and each appearance is drawn once.
    @Test func aCharacterIsDrawnOnceForEachAppearance() throws {
        let suggestions = SuggestionPictures()
        let pictures = BotPictures(pictures: [:])
        let light = try #require(suggestions.png(for: forge, members: [], pictures: pictures, dark: false))
        let dark = try #require(suggestions.png(for: forge, members: [], pictures: pictures, dark: true))
        #expect(light != dark)
        #expect(suggestions.draws == 2)
        #expect(suggestions.png(for: forge, members: [], pictures: pictures, dark: false) == light)
        #expect(suggestions.png(for: forge, members: [], pictures: pictures, dark: true) == dark)
        #expect(suggestions.draws == 2)
    }

    /// A picture of its own and Hermes's mark look the same in both, so they're drawn once.
    @Test func aPictureAndHermesAreTheSameInBothAppearances() throws {
        let suggestions = SuggestionPictures()
        let pictures = BotPictures(pictures: ["forge": webp])
        for bot in [forge, hermes] {
            let light = try #require(suggestions.png(for: bot, members: [], pictures: pictures, dark: false))
            #expect(suggestions.png(for: bot, members: [], pictures: pictures, dark: true) == light)
        }
        #expect(suggestions.draws == 2)
    }

    /// The app's own Theme setting first; System follows the phone.
    @Test func theAppsThemeSettingWinsOverThePhones() {
        #expect(SuggestionPictures.isDark(theme: "dark", phoneIsDark: false))
        #expect(!SuggestionPictures.isDark(theme: "light", phoneIsDark: true))
        #expect(SuggestionPictures.isDark(theme: "system", phoneIsDark: true))
        #expect(!SuggestionPictures.isDark(theme: nil, phoneIsDark: false))
    }

    /// Theme Dark, phone light: a local alert and a push both draw the dark picture. The app
    /// writes that answer beside the pictures; a push reads it even when the phone is light.
    @Test func bothWritersChooseTheDarkPictureWhenThemeIsDarkAndThePhoneIsLight() throws {
        let pictures = FileManager.default.temporaryDirectory.appending(path: "usualbot-theme-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: pictures) }
        try "home".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        let light = Data([0x4C])
        let dark = Data([0x44])
        try light.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        try dark.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: true)))
        try "dark".write(to: pictures.appending(path: "appearance"), atomically: true, encoding: .utf8)

        let appDark = SuggestionPictures.isDark(theme: "dark", phoneIsDark: false)
        let pushDark = NotificationPictureLookup.isDark(pictures: pictures, fallback: false)
        let appPicture = NotificationPictureLookup.picture(
            speaker: "forge", dark: appDark, group: "group.usual", signatureHasGroup: true, pictures: pictures,
            pushGateway: "home", savedGatewayIDs: ["home"])
        let pushPicture = NotificationPictureLookup.picture(
            speaker: "forge", dark: pushDark, group: "group.usual", signatureHasGroup: true, pictures: pictures,
            pushGateway: "home", savedGatewayIDs: ["home"])
        #expect(appDark)
        #expect(pushDark)
        #expect(appPicture == dark)
        #expect(pushPicture == dark)
    }
}

/// A PNG's pixels as RGBA bytes.
private struct Pixels {
    let width: Int
    let height: Int
    private let bytes: [UInt8]

    init(_ png: Data) throws {
        let source = try #require(CGImageSourceCreateWithData(png as CFData, nil))
        let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
        width = image.width
        height = image.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let context = try #require(
            CGContext(
                data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        self.bytes = bytes
    }

    private func pixel(_ x: Int, _ y: Int) -> [UInt8] {
        let start = (y * width + x) * 4
        return Array(bytes[start..<start + 4])
    }

    /// Distinct visible colours, so neither transparent nor one flat colour.
    var colours: Set<[UInt8]> {
        var seen = Set<[UInt8]>()
        for y in stride(from: 0, to: height, by: 4) {
            for x in stride(from: 0, to: width, by: 4) where pixel(x, y)[3] > 0 { seen.insert(pixel(x, y)) }
        }
        return seen
    }

    var isOpaqueInTheMiddle: Bool { pixel(width / 2, height / 2)[3] == 255 }

    func isMostlyRed(x: Int, y: Int) -> Bool {
        let p = pixel(x, y)
        return p[0] > 200 && p[2] < 100
    }

    func isMostlyBlue(x: Int, y: Int) -> Bool {
        let p = pixel(x, y)
        return p[2] > 200 && p[0] < 100
    }
}
