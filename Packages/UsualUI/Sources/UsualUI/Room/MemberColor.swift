import HermesKit
import SwiftUI

/// Each Bot's colour in a room: its avatar's own, so a name matches the face beside it wherever it
/// shows, on messages, quotes and the member list. Bots' colours can be anything, yellow included,
/// so it's darkened as far as the light pane needs to read it and lightened as far as the dark one
/// does.
enum MemberColor {
    static func color(for contact: Contact) -> Color {
        let rgb = base(for: contact)
        return Color(light: rgb.readableUnderWhite, dark: rgb.readableOnDark)
    }

    /// The avatar's colour: the Bot's own, else the one its ID picks (`AgentAvatar`).
    static func base(for contact: Contact) -> RGB {
        let style = AvatarStyle(seed: contact.id, paletteCount: Theme.agentColors.count)
        return contact.tint.flatMap(RGB.init(css:)) ?? Theme.agentColors[style.paletteIndex]
    }
}

extension RGB {
    /// The contrast of this colour as text on the dark pane, from 1 to 21. Text wants at least 4.5.
    var contrastOnDark: Double {
        func luminance(_ rgb: RGB) -> Double {
            func linear(_ channel: Double) -> Double {
                channel <= 0.03928 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * linear(rgb.red) + 0.7152 * linear(rgb.green) + 0.0722 * linear(rgb.blue)
        }
        return (luminance(self) + 0.05) / (luminance(RGB(0x141414)) + 0.05)
    }

    /// This colour, lightened toward white only as far as the dark pane needs to read it.
    var readableOnDark: RGB {
        var rgb = self
        while rgb.contrastOnDark < 4.5 {
            rgb = RGB(
                red: rgb.red + (1 - rgb.red) * 0.06, green: rgb.green + (1 - rgb.green) * 0.06,
                blue: rgb.blue + (1 - rgb.blue) * 0.06)
        }
        return rgb
    }
}

extension Color {
    /// `light` in light mode and `dark` in dark mode.
    init(light: RGB, dark: RGB) {
        #if canImport(AppKit)
            self.init(
                nsColor: NSColor(name: nil) { appearance in
                    let rgb = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
                    return NSColor(srgbRed: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1)
                })
        #else
            self.init(
                uiColor: UIColor { traits in
                    let rgb = traits.userInterfaceStyle == .dark ? dark : light
                    return UIColor(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1)
                })
        #endif
    }
}
