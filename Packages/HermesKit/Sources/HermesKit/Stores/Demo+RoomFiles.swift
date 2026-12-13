#if DEBUG
    import CoreGraphics
    import Foundation
    import ImageIO
    import UniformTypeIdentifiers

    /// The files you sent the demo room: a picture drawn here and a short checklist. Made up.
    enum DemoRoomFiles {
        static let imageID = "att_0d3f6a1c9b2e4f5a8c7d6e5f4a3b2c1d"
        static let checklistID = "att_7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b"

        static var sent: [RoomFile] {
            [
                RoomFile(
                    attachmentID: imageID, eventID: "demo-post", kind: .image, name: "launch-hero.png",
                    size: hero.count, mime: "image/png"),
                RoomFile(
                    attachmentID: checklistID, eventID: "demo-post", kind: .file, name: "launch-checklist.md",
                    size: checklist.utf8.count, mime: "text/markdown"),
            ]
        }

        static var data: [String: Data] { [imageID: hero, checklistID: Data(checklist.utf8)] }

        private static let checklist = """
            # Launch checklist

            - [x] Search behind a flag
            - [ ] Migration on staging
            - [ ] Post read by Scribe
            - [ ] Pricing page unchanged
            """

        /// A wide gradient with a search bar, as PNG.
        private static let hero: Data = {
            let (width, height) = (640, 360)
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                let context = CGContext(
                    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return Data() }
            let colors = [
                CGColor(srgbRed: 0.43, green: 0.48, blue: 1, alpha: 1),
                CGColor(srgbRed: 0.05, green: 0.65, blue: 0.91, alpha: 1),
            ]
            if let gradient = CGGradient(colorsSpace: space, colors: colors as CFArray, locations: [0, 1]) {
                context.drawLinearGradient(
                    gradient, start: .zero, end: CGPoint(x: width, y: height), options: [])
            }
            context.setFillColor(CGColor(gray: 1, alpha: 0.92))
            context.addPath(
                CGPath(
                    roundedRect: CGRect(x: 120, y: 156, width: 400, height: 48), cornerWidth: 24, cornerHeight: 24,
                    transform: nil))
            context.fillPath()
            context.setStrokeColor(CGColor(gray: 0.45, alpha: 1))
            context.setLineWidth(4)
            context.strokeEllipse(in: CGRect(x: 140, y: 168, width: 20, height: 20))
            context.move(to: CGPoint(x: 157, y: 171))
            context.addLine(to: CGPoint(x: 166, y: 162))
            context.strokePath()
            guard let image = context.makeImage() else { return Data() }
            let output = NSMutableData()
            guard
                let destination = CGImageDestinationCreateWithData(
                    output as CFMutableData, UTType.png.identifier as CFString, 1, nil)
            else { return Data() }
            CGImageDestinationAddImage(destination, image, nil)
            CGImageDestinationFinalize(destination)
            return output as Data
        }()
    }
#endif
