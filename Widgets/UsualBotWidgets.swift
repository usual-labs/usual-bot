import HermesKit
import SwiftUI
import WidgetKit

/// The widget extension: who waits on you and who works (Home Screen, Lock Screen, the Mac's
/// desktop). It reads only what the app leaves in the App Group folder (`GlanceStore`) and never
/// reaches the gateway.
@main
struct UsualBotWidgets: WidgetBundle {
    var body: some Widget {
        GlanceWidget()
    }
}

extension Color {
    /// `#RRGGBB`, or grey for anything else.
    init(hex: String) {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
            self = .gray
            return
        }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255)
    }
}

/// A Bot's avatar as the app drew it (`GlanceStore.picture`), or its colour and initial where the
/// app hasn't drawn one; a room as its colour and two people.
struct ChatDot: View {
    let id: String
    let name: String
    let tint: String
    var isRoom = false
    var size: CGFloat = 26

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Group {
            if !isRoom, let picture = Self.picture(id, dark: Self.isDark(fallback: colorScheme == .dark)) {
                picture
                    .resizable()
                    .interpolation(.high)
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(Circle())
            } else {
                Circle()
                    .fill(Color(hex: tint).gradient)
                    .frame(width: size, height: size)
                    .overlay {
                        if isRoom {
                            Image(systemName: "person.2.fill")
                                .font(.system(size: size * 0.42, weight: .semibold))
                                .foregroundStyle(.white)
                        } else {
                            Text(String(name.prefix(1)).uppercased())
                                .font(.system(size: size * 0.5, weight: .semibold, design: .rounded))
                                .foregroundStyle(.white)
                        }
                    }
            }
        }
        .accessibilityHidden(true)
    }

    /// The app's saved answer, else this widget's appearance, as a push does.
    private static func isDark(fallback: Bool) -> Bool {
        GlanceStore.appGroup()?.pictureAppearanceIsDark() ?? fallback
    }

    private static func picture(_ id: String, dark: Bool) -> Image? {
        guard let data = GlanceStore.appGroup()?.picture(for: id, dark: dark) else { return nil }
        #if os(iOS)
            return UIImage(data: data).map(Image.init(uiImage:))
        #else
            return NSImage(data: data).map(Image.init(nsImage:))
        #endif
    }
}
