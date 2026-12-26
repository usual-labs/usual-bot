#if DEBUG
    import CoreGraphics
    import Foundation
    import HermesKit
    import ImageIO

    /// `USUALBOT_SHOW_LONG_DRAFT` with the demo: the open chat's box starts with a made-up
    /// 14-line draft about search, focused. Debug builds only.
    /// - `1`: the draft alone.
    /// - `files`: the same, with two demo images attached.
    /// - `editor`: the same as `1`, with the editor already open.
    enum LongDraftDemo {
        enum Mode: String {
            case draft = "1", files, editor
        }

        static var mode: Mode? {
            let demo =
                ProcessInfo.processInfo.environment["USUALBOT_DEMO"] == "1"
                || ProcessInfo.processInfo.arguments.contains("--demo")
            guard demo, let value = ProcessInfo.processInfo.environment["USUALBOT_SHOW_LONG_DRAFT"] else {
                return nil
            }
            return Mode(rawValue: value)
        }

        /// A product note, plain English, no real names.
        static let text = """
            Search should find a chat by the words in it.
            A Bot's name should match as well.
            Keep the list in the order each chat was last opened.
            Pinned chats stay at the top of the list.
            A room should show who spoke last.
            Unread counts sit on the row, not in the name.
            Search waits until typing pauses.
            An empty search shows the recent chats.
            A result opens that chat at the matching line.
            The matching words are marked in the message.
            Escape clears the search and returns to the chat.
            The message box keeps its draft while search is open.
            Rooms appear in the same results as chats.
            Search still works offline on what this device already holds.
            """

        /// Two small made-up pictures, so the chips row can be shown without Photos.
        static var images: [Attachment] {
            [
                png(named: "search-empty.png", red: 0.35, green: 0.45, blue: 0.85),
                png(named: "search-match.png", red: 0.85, green: 0.45, blue: 0.35),
            ]
        }

        private static func png(named name: String, red: CGFloat, green: CGFloat, blue: CGFloat) -> Attachment {
            let size = 64
            var pixels = [UInt8](repeating: 0, count: size * size * 4)
            for i in 0..<(size * size) {
                pixels[i * 4] = UInt8(red * 255)
                pixels[i * 4 + 1] = UInt8(green * 255)
                pixels[i * 4 + 2] = UInt8(blue * 255)
                pixels[i * 4 + 3] = 255
            }
            let data: Data = pixels.withUnsafeMutableBytes { raw in
                guard
                    let ctx = CGContext(
                        data: raw.baseAddress, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
                        space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
                    let image = ctx.makeImage()
                else { return Data() }
                let out = NSMutableData()
                guard let dest = CGImageDestinationCreateWithData(out, "public.png" as CFString, 1, nil) else {
                    return Data()
                }
                CGImageDestinationAddImage(dest, image, nil)
                CGImageDestinationFinalize(dest)
                return out as Data
            }
            return Attachment(name: name, data: data)
        }
    }
#endif
