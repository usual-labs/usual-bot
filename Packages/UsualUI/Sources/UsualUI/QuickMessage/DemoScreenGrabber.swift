import Foundation
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

/// The demo's stand-in for the screen: everything's allowed, and a grab gives a made-up window or
/// selection, so the panel's chips show without a real screen or a permission.
@MainActor public final class DemoScreenGrabber: ScreenGrabber {
    public init() {}

    public var frontAppName: String? { "Safari" }

    public func noteFrontApp() {}

    public func access(_ permission: ScreenPermission) -> ScreenAccess { .granted }

    public func requestAccess(_ permission: ScreenPermission) async -> Bool { true }

    public func openPrivacySettings(_ permission: ScreenPermission) {}

    public func grab(_ grab: ScreenGrab) async throws -> ScreenClip? {
        switch grab {
        case .selectedText:
            return ScreenClip(
                .text(
                    "Revenue for the quarter rose 12% to $4.1M, led by the Northwind renewal.\nChurn held at 2.3%."),
                source: "Safari")
        case .frontWindow, .area:
            guard let picture = Self.samplePicture() else {
                throw ScreenGrabFailure(String(localized: "The sample picture couldn't be made."))
            }
            return ScreenClip(.picture(picture), source: grab == .frontWindow ? "Safari" : nil)
        }
    }

    /// A made-up browser window with a chart, as PNG.
    private static func samplePicture() -> Data? {
        let renderer = ImageRenderer(content: SampleWindow())
        renderer.scale = 2
        guard let image = renderer.cgImage else { return nil }
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        return CGImageDestinationFinalize(destination) ? data as Data : nil
    }

    private struct SampleWindow: View {
        private let bars: [CGFloat] = [0.45, 0.6, 0.52, 0.74, 0.68, 0.9]

        var body: some View {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    ForEach([Color.red, .yellow, .green], id: \.self) { Circle().fill($0).frame(width: 10, height: 10) }
                    Spacer()
                    Text(verbatim: "reports.example.com/q3")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                    Spacer()
                }
                .padding(10)
                .background(Color(white: 0.93))
                VStack(alignment: .leading, spacing: 12) {
                    Text(verbatim: "Quarterly revenue").font(.system(size: 18, weight: .semibold))
                    HStack(alignment: .bottom, spacing: 14) {
                        ForEach(bars.indices, id: \.self) { index in
                            RoundedRectangle(cornerRadius: 3)
                                .fill(Color.blue.opacity(0.75))
                                .frame(width: 34, height: 150 * bars[index])
                        }
                    }
                    .frame(height: 150, alignment: .bottom)
                    Text(verbatim: "Up 12% on last quarter").font(.system(size: 12)).foregroundStyle(.secondary)
                }
                .padding(18)
            }
            .frame(width: 360)
            .background(Color.white)
            .foregroundStyle(Color.black)
            .clipShape(RoundedRectangle(cornerRadius: 10))
        }
    }
}
