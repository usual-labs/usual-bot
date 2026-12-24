#if os(macOS)
    import AppKit
    import ImageIO
    import Testing
    import UniformTypeIdentifiers

    @testable import UsualUI

    /// A private pasteboard, so the tests never touch the clipboard.
    @MainActor struct PastedAttachmentsTests {
        private let pasteboard = NSPasteboard.withUniqueName()
        private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

        @Test func aScreenshotIsAttached() {
            pasteboard.clearContents()
            pasteboard.setData(png, forType: .png)
            pasteboard.setData(Data("tiff".utf8), forType: .tiff)
            #expect(PastedAttachments.item(on: pasteboard) == .image(png, .png))
        }

        @Test func filesCopiedInFinderAreAttachedNotTheirNames() {
            let url = URL(fileURLWithPath: "/tmp/report.pdf")
            pasteboard.clearContents()
            pasteboard.writeObjects([url as NSURL])
            pasteboard.setString("report.pdf", forType: .string)
            #expect(PastedAttachments.item(on: pasteboard) == .files([url]))
        }

        @Test func textPastesAsTextEvenWithAPictureOfIt() {
            pasteboard.clearContents()
            pasteboard.setString("Q3 revenue", forType: .string)
            pasteboard.setData(png, forType: .png)
            #expect(PastedAttachments.item(on: pasteboard) == nil)
        }

        @Test func aWebLinkPastesAsText() {
            pasteboard.clearContents()
            pasteboard.writeObjects([URL(string: "https://hermes.example.com")! as NSURL])
            #expect(PastedAttachments.item(on: pasteboard) == nil)
        }

        @Test func pastedImagesAreNamedForTheirType() async {
            let attachments = await PastedAttachments.load(.image(png, .png)).attachments
            #expect(attachments.map(\.name) == ["Image.png"])
        }

        /// Copy in the picture viewer, then ⌘V: a PNG stays a PNG with its own bytes, not the TIFF
        /// an `NSImage` puts there, which goes out re-encoded as a JPEG.
        @Test func aPictureCopiedInTheViewerPastesAsItself() throws {
            let picture = try #require(Self.picture(.png))
            PictureActions.copy(picture, name: "chart.png", to: pasteboard)
            #expect(PastedAttachments.item(on: pasteboard) == .image(picture, .png))
            // Still an image for apps that read one.
            #expect(NSImage(pasteboard: pasteboard) != nil)
        }

        /// A 2 × 2 picture encoded as `type`.
        private static func picture(_ type: UTType) -> Data? {
            guard
                let context = CGContext(
                    data: nil, width: 2, height: 2, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
                let image = context.makeImage()
            else { return nil }
            let data = NSMutableData()
            guard let destination = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil)
            else { return nil }
            CGImageDestinationAddImage(destination, image, nil)
            return CGImageDestinationFinalize(destination) ? data as Data : nil
        }

        @Test func onlyCommandVPastes() throws {
            func key(
                _ characters: String, _ modifiers: NSEvent.ModifierFlags, code: UInt16 = 9, plain: String? = nil
            ) throws -> NSEvent {
                try #require(
                    NSEvent.keyEvent(
                        with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: 0,
                        context: nil, characters: characters, charactersIgnoringModifiers: plain ?? characters,
                        isARepeat: false, keyCode: code))
            }
            #expect(PastedAttachments.isPaste(try key("v", .command)))
            #expect(PastedAttachments.isPaste(try key("v", [.command, .capsLock])))
            #expect(!PastedAttachments.isPaste(try key("v", [.command, .shift, .option])))
            #expect(!PastedAttachments.isPaste(try key("v", [])))
            #expect(!PastedAttachments.isPaste(try key("c", .command, code: 8)))
            // A Russian layout types м on V's key, and v there with ⌘ held.
            #expect(PastedAttachments.isPaste(try key("v", .command, plain: "м")))
        }
    }
#endif
