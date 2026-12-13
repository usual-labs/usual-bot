import SwiftUI
import WidgetKit

/// The widget extension: who waits on you and who works (Home Screen, Lock Screen, the Mac's
/// desktop), and on iPhone the Live Activity for a reply you sent. It reads only what the app
/// leaves in the App Group folder (`GlanceStore`) and never reaches the gateway.
@main
struct UsualBotWidgets: WidgetBundle {
    var body: some Widget {
        GlanceWidget()
        #if os(iOS)
            ReplyLiveActivity()
        #endif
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

/// A Bot as its colour and initial: the widget has no pictures.
struct ChatDot: View {
    let name: String
    let tint: String
    var isRoom = false
    var size: CGFloat = 26

    var body: some View {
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
            .accessibilityHidden(true)
    }
}
