#if DEBUG
    import CoreGraphics
    import Foundation
    import ImageIO
    import UniformTypeIdentifiers

    /// Forge's chat yesterday: a screenshot you marked up, and Forge's three of the fixed page, so
    /// the picture viewer has a chat to step through. Drawn here, so the demo needs no files.
    enum DemoPictures {
        static let markedPath = "/home/hermes/shared/search-phone-marked.png"
        static let desktopPath = "/home/hermes/.hermes/profiles/forge/cache/screenshots/search-desktop.png"
        static let tabletPath = "/home/hermes/.hermes/profiles/forge/cache/screenshots/search-tablet.png"
        static let phonePath = "/home/hermes/.hermes/profiles/forge/cache/screenshots/search-phone.png"

        static var turn: [HistoryMessage] {
            [
                HistoryMessage(
                    role: "user",
                    text: """
                        The search page is off on a phone.

                        Notes on search-phone-marked.png: 1: the Filter button is cut off; 2: the last result runs \
                        into the footer
                        @image:\(markedPath)
                        """),
                HistoryMessage(role: "tool", name: "write_file", context: "web/search/results.css"),
                HistoryMessage(role: "tool", name: "browser_screenshot", context: "localhost:3000/search, 3 widths"),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        Fixed both: the filter row wraps on narrow screens, and the results leave room for \
                        the footer. Here it is at three widths.
                        MEDIA:\(desktopPath)
                        MEDIA:\(tabletPath)
                        MEDIA:\(phonePath)
                        """),
            ]
        }

        static var files: [String: Data] {
            [
                markedPath: page(width: 390, height: 844, fixed: false),
                desktopPath: page(width: 1280, height: 800, fixed: true),
                tabletPath: page(width: 640, height: 860, fixed: true),
                phonePath: page(width: 390, height: 844, fixed: true),
            ].compactMapValues { $0 }
        }

        /// A search page: a bar, a search field, a filter button and result rows. Unfixed, the
        /// filter button runs off the edge, the last row overlaps the footer, and two red rings
        /// mark them, as pins would.
        private static func page(width: Int, height: Int, fixed: Bool) -> Data? {
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                let context = CGContext(
                    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return nil }
            let (w, h) = (CGFloat(width), CGFloat(height))
            // Core Graphics counts up from the bottom; `top` counts down, as a page does.
            func top(_ y: CGFloat, _ height: CGFloat) -> CGFloat { h - y - height }
            func fill(_ rect: CGRect, _ color: CGColor, radius: CGFloat = 0) {
                context.setFillColor(color)
                context.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
                context.fillPath()
            }
            let accent = CGColor(srgbRed: 0.43, green: 0.48, blue: 1, alpha: 1)
            fill(CGRect(x: 0, y: 0, width: w, height: h), CGColor(srgbRed: 0.98, green: 0.98, blue: 0.99, alpha: 1))
            fill(CGRect(x: 0, y: top(0, 64), width: w, height: 64), accent)
            let margin = w * 0.06
            let filterWidth: CGFloat = 120
            let fieldWidth = fixed ? w - 2 * margin - filterWidth - 12 : w - 2 * margin
            fill(
                CGRect(x: margin, y: top(88, 48), width: fieldWidth, height: 48),
                CGColor(gray: 1, alpha: 1), radius: 24)
            // Unfixed, the button starts past the field and runs off the screen.
            let filterX = fixed ? margin + fieldWidth + 12 : w - margin + 8
            fill(CGRect(x: filterX, y: top(88, 48), width: filterWidth, height: 48), accent, radius: 24)
            let footer: CGFloat = 72
            fill(CGRect(x: 0, y: 0, width: w, height: footer), CGColor(gray: 0.86, alpha: 1))
            let rows = 6
            let rowHeight = (h - 160 - footer - (fixed ? 24 : -28)) / CGFloat(rows) - 12
            for row in 0..<rows {
                let y = 160 + CGFloat(row) * (rowHeight + 12)
                fill(
                    CGRect(x: margin, y: top(y, rowHeight), width: w - 2 * margin, height: rowHeight),
                    CGColor(gray: 1, alpha: 1), radius: 12)
                fill(
                    CGRect(x: margin + 16, y: top(y + 16, 14), width: (w - 2 * margin) * 0.5, height: 14),
                    CGColor(gray: 0.3, alpha: 1), radius: 7)
                fill(
                    CGRect(x: margin + 16, y: top(y + 40, 10), width: (w - 2 * margin) * 0.75, height: 10),
                    CGColor(gray: 0.75, alpha: 1), radius: 5)
            }
            if !fixed {
                context.setStrokeColor(CGColor(srgbRed: 0.93, green: 0.2, blue: 0.2, alpha: 1))
                context.setLineWidth(5)
                context.strokeEllipse(in: CGRect(x: w - 70, y: top(70, 84), width: 84, height: 84))
                context.strokeEllipse(in: CGRect(x: w / 2 - 60, y: top(h - footer - 50, 100), width: 120, height: 100))
            }
            guard let image = context.makeImage() else { return nil }
            let output = NSMutableData()
            guard
                let destination = CGImageDestinationCreateWithData(
                    output as CFMutableData, UTType.png.identifier as CFString, 1, nil)
            else { return nil }
            CGImageDestinationAddImage(destination, image, nil)
            return CGImageDestinationFinalize(destination) ? output as Data : nil
        }
    }
#endif
