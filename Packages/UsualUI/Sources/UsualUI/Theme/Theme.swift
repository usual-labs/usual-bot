import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// The app's colours: a near-black window in dark mode, with each surface a step lighter than the
/// one behind it.
public enum Theme {
    /// Window background behind the sidebar and the chat pane.
    public static let window = Color(light: 0xF5F5F5, dark: 0x101010)
    /// The chat pane.
    public static let pane = Color(light: 0xFFFFFF, dark: 0x141414)
    /// The agent's bubbles and the cards in a conversation.
    static let bubble = Color(light: 0xF0F0F0, dark: 0x202020)
    /// What floats over a conversation: the message box, the name pill and their kin.
    static let surface = Color(light: 0xFFFFFF, dark: 0x1F1F1F)
    /// What floats over a message's own words and has to hide them: a step lighter than `bubble`.
    static let floating = Color(light: 0xFFFFFF, dark: 0x2C2C2C)
    /// Between a conversation's rows, before what a row adds of its own.
    static let rowSpacing: CGFloat = 12
    /// Chat text: 15 pt on the Mac, and 18 pt with a 24 pt line on iPhone, as in Grok's phone app,
    /// since a phone is held further from the eye. On the Mac, the spacing is as measured in Grok's
    /// Mac app: lines 1.5 times the size, paragraphs 14 pt apart, a list's items closer than that, and
    /// letters a little looser than the system font's own, so a long reply reads less dense.
    #if os(macOS)
        static let messageSize: CGFloat = 15
        static let messageLineSpacing: CGFloat = 5
        static let messageBlockSpacing: CGFloat = 14
        static let messageItemSpacing: CGFloat = 8
        static let messageTracking: CGFloat = 0.2
        /// Between your message and the reply, and a reply and your next message. The stack
        /// already leaves 12 pt between rows, so a turn adds this much more.
        static let turnSpacing: CGFloat = 12
        /// The hover bar under a reply (`MessageRow`).
        static let replyBarHeight: CGFloat = 20
        /// From a reply's words to its hover bar, so the bar's icons start 12 pt under the last
        /// line's descenders (December 2026, the developer's call: at 3.5 they sat on the words).
        /// 7.5 rounds to 8 at actual size and one step up: 11.5 and 12 pt to the icons' ink.
        static let replyBarGap: CGFloat = 7.5
        /// Under the bar, so its icons clear the next message's words by at least 16 pt in a run of
        /// replies: nearer their own reply than the next one.
        static let replyBarClearance: CGFloat = 10
        /// What a reply adds to the rows' own spacing for its hover bar to fit under it, whatever
        /// comes next: the least room there is under one.
        static func replyBarRoom(for zoom: DynamicTypeSize) -> CGFloat {
            let room = [replyBarGap, replyBarHeight, replyBarClearance].map { zoomed($0, for: zoom) }
            return max(0, room.reduce(0, +) - rowSpacing)
        }
        /// Between the lines of what you type: 15 pt lines 21 pt apart, roomier than a text field's
        /// own 17.5 pt and closer than a reply's 23 pt, as you read it while you write it.
        static let typedLineSpacing: CGFloat = 3
    #else
        static let messageSize: CGFloat = 18
        static let messageLineSpacing: CGFloat = 2.5
        static let messageBlockSpacing: CGFloat = 10
    #endif
    /// The widest a message or card grows, so lines stay readable in a wide window.
    static let bubbleWidth: CGFloat = 560
    /// On iPhone an agent's messages and cards stop short of the right edge, as in Grok's phone
    /// app, so they read as the agent's side even when long.
    #if os(iOS)
        static let agentSideRoom: CGFloat = 44
        static let bubblePadding: CGFloat = 14
    #else
        static let agentSideRoom: CGFloat = 0
        static let bubblePadding: CGFloat = 12
    #endif
    /// A conversation's column, and the message box under it. 768 pt on the Mac (December 2026,
    /// the developer's call): at 960 your bubbles and the box sat far out from the Bot's replies,
    /// which keep `bubbleWidth`. iPad keeps 960, as it was.
    #if os(macOS)
        static let columnWidth: CGFloat = 768
    #else
        static let columnWidth: CGFloat = 960
    #endif
    public static let border = Color(light: 0xE6E6E6, dark: 0x2E2E2E)
    /// The buttons at the top of a Mac profile, under the pointer.
    static let barHover = Color(light: 0xE4E4E4, dark: 0x3A3A3A)
    /// The Mac message box's edge, a step stronger than `border` so the solid box reads on the pane.
    static let boxEdge = Color(light: 0xD9D9D9, dark: 0x3A3A3A)
    /// A card on the message box's glass, such as a quote waiting to send, and its edge. The box's
    /// colour moves with what's behind it and whether its window is the one you're at (#101010 to
    /// #393939 in dark mode), so these are see-through: a solid grey was lighter than the box on one
    /// and darker on another. Plain colours, not system fills, which the glass draws as vibrancy.
    /// 11 % white keeps `secondaryInk` at 3:1 on the card over the lightest box.
    static let cardOnGlass = Color(light: 0xFFFFFF, dark: 0xFFFFFF, darkOpacity: 0.11)
    static let cardOnGlassEdge = Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.10, darkOpacity: 0.10)
    /// The Mac sidebar footer's pop-ups: a white wash inside their glass in light mode, where the
    /// glass alone came out darker than the sidebar under it (214 on 245), as if sunk into it.
    /// Clear in dark, where the glass is already lighter than the sidebar.
    static let popUpWash = Color(light: 0xFFFFFF, dark: 0xFFFFFF, lightOpacity: 0.9, darkOpacity: 0)
    /// A button drawn on those pop-ups (Needs You's Update): white with `cardOnGlassEdge` in light,
    /// as a bordered button is, and a lighter grey in dark.
    static let buttonOnGlass = Color(light: 0xFFFFFF, dark: 0xFFFFFF, darkOpacity: 0.18)
    /// Under the Mac picture viewer's round glass buttons: dark enough that their white glyphs
    /// read at 4.5:1 over a white picture (55 % measured 4.6:1, too close), and over the dark
    /// backdrop they look as they did without it.
    static let pictureButtonBacking = Color.black.opacity(0.6)
    /// Off-white and a mid grey in dark mode, as measured in Grok's Mac app: pure white on these
    /// near-black surfaces made regular text look bold. The grey still reads at 4.5:1 or more on
    /// every surface here, the glass message box included.
    public static let ink = Color(light: 0x111111, dark: 0xF0F0F0)
    public static let secondaryInk = Color(light: 0x5C5C5C, dark: 0x9E9E9E)
    /// Quiet text in the call settings panel only. Dark `#B0B0B0` reads at 4.5:1 on the iPhone
    /// sheet's fills, where `secondaryInk`'s `#9E9E9E` does not. The rest of the app keeps
    /// `secondaryInk`.
    static let callPanelSecondary = Color(light: 0x5C5C5C, dark: 0xB0B0B0)
    /// The call settings popover's fill: opaque, so a busy chat doesn't show through.
    static let callPanelFill = Color(light: 0xFFFFFF, dark: 0x1E1E1E)
    /// The hairline above Engine in the call settings panel.
    static let callPanelHairline = Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.10, darkOpacity: 0.09)
    #if os(iOS)
        /// Placeholders: at least 4.5:1 on the fields that use it, and well short of typed `ink`, so an
        /// empty box doesn't read as a draft (5.2:1 on the message box). The Mac keeps the system's.
        static let placeholderInk = Color(light: 0x6B6B6B, dark: 0x9E9E9E)
    #endif
    #if os(macOS)
        /// Find and ⌘K placeholders. Light `#4E4E4E`: `secondaryInk` drew at 4.06:1 on Search's
        /// `#E7E7E7` fill. Dark stays `#9E9E9E`, which already reads on both fields. Still short of
        /// typed `ink`, so an empty field doesn't look filled in.
        static let macPlaceholderInk = Color(light: 0x4E4E4E, dark: 0x9E9E9E)
    #endif
    /// ✕ and Stop on the Mac while you dictate: a clear step from the box, so `ink` on it reads as
    /// a button to press (5.0:1 dark, the mockup's; the idle buttons' fill gave 2.9:1).
    static let takeButton = Color(light: 0xCACAD0, dark: 0x666666)
    /// Inline code in a reply: quieter than the words around it, on a faint chip.
    static let codeInk = Color(light: 0x4D4D4D, dark: 0xA8A8A8)
    static let codeChip = ink.opacity(0.05)
    /// The selected contact row in the sidebar.
    public static let selection = Color(light: 0xEBEBEB, dark: 0x2A2A2A)
    /// Primary buttons and unread badges.
    public static let primary = Color(light: 0x111111, dark: 0xFFFFFF)
    public static let primaryInk = Color(light: 0xFFFFFF, dark: 0x111111)
    /// Your bubbles, in chats and rooms alike. Not the Bot's colour: white on it only reaches 4.5:1,
    /// and a long message became a bright block that made the dark text around it harder to read.
    public static let userBubble = Color(light: 0x1C1C1C, dark: 0x3A3A3A)
    public static let userBubbleInk = Color(light: 0xFFFFFF, dark: 0xFFFFFF)
    public static let needsYouFill = Color(light: 0xFFF1D6, dark: 0x3A2A0A)
    public static let needsYouInk = Color(light: 0x8A5300, dark: 0xF5C36B)
    /// The dot on the Mac sidebar's Plugins button when the gateway's plugin can be updated: yellow,
    /// as asked, and darker in light mode so it shows on the sidebar's glass.
    static let updateDot = Color(light: 0xE09B00, dark: 0xF5C36B)
    /// The NEW line above unread replies: blue, as in Grok, the one colour in a transcript of greys.
    static let newLine = Color(light: 0x1F5FD6, dark: 0x5B95F5)
    /// The pill counting new messages below, in the NEW line's blue: deep enough in dark mode for
    /// white text at 4.5:1.
    static let newPill = Color(light: 0x1F5FD6, dark: 0x2F6FE4)
    public static let danger = Color(light: 0xB42318, dark: 0xF97066)
    /// Code blocks, which sit on a bubble, and a result's report. A folded line's rows hang off a
    /// rail instead (`FoldedRow`).
    public static let codeFill = Color(light: 0xFAFAFA, dark: 0x1A1A1A)
    public static let online = Color(hex: 0x1FA971)
    /// Behind a message search jumped to: a pale fill text reads on, ringed by `foundBorder`, which
    /// stands out from the pane at 3:1 or more in both appearances.
    static let foundFill = Color(light: 0xFFF0C2, dark: 0x3D3212)
    static let foundBorder = Color(light: 0xB87A00, dark: 0xE0B04A)
    /// Find's words in the message shown, as Safari and Notes mark them: a bright yellow, with
    /// `findCurrentInk` on it whatever the bubble's ink (11.6:1 in both appearances).
    static let findCurrent = Color(light: 0xFFC21A, dark: 0xF5C542)
    static let findCurrentInk = Color(hex: 0x111111)
    /// Find's words in the other messages it matched: the same yellow, faint enough that each ink
    /// keeps reading on it, on any bubble (`design-system.md`).
    static let findMatch = Color(light: 0xFFC21A, dark: 0xF5C542, lightOpacity: 0.35, darkOpacity: 0.18)

    /// Avatar colours for agents whose profile doesn't set one.
    static let agentColors: [RGB] = [0x6E7BFF, 0x1FA971, 0xF2A30F, 0xF0565E, 0x8B5CF6, 0x0EA5E9].map(RGB.init)
    public static let agentPalette = agentColors.map(Color.init)
}

/// A parsed colour, kept separate from `Color` so it can be tested.
public struct RGB: Equatable, Sendable {
    public let red: Double
    public let green: Double
    public let blue: Double

    public init(_ value: UInt32) {
        red = Double((value >> 16) & 0xFF) / 255
        green = Double((value >> 8) & 0xFF) / 255
        blue = Double(value & 0xFF) / 255
    }

    init(red: Double, green: Double, blue: Double) {
        self.red = red
        self.green = green
        self.blue = blue
    }

    /// Accepts `#RRGGBB` or `RRGGBB`; returns `nil` for anything else.
    public init?(hex: String) {
        var digits = Substring(hex.trimmingCharacters(in: .whitespaces))
        if digits.hasPrefix("#") { digits = digits.dropFirst() }
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return nil }
        self.init(value)
    }

    /// The CSS colours Hermes stores for bots: `#RRGGBB`, or `hsl()` / `hsla()` in either the
    /// space-separated (`hsl(180 68% 58%)`) or comma-separated (`hsl(180, 68%, 58%)`) form.
    /// Alpha is ignored. Returns `nil` for anything else.
    public init?(css: String) {
        let text = css.trimmingCharacters(in: .whitespaces).lowercased()
        if let rgb = RGB(hex: text) {
            self = rgb
            return
        }
        guard text.hasPrefix("hsl"), let open = text.firstIndex(of: "("), text.hasSuffix(")") else { return nil }
        let inner = text[text.index(after: open)..<text.index(before: text.endIndex)]
        let parts = inner.split(whereSeparator: { " ,/".contains($0) }).map(String.init)
        guard parts.count >= 3,
            let hue = Double(parts[0].replacingOccurrences(of: "deg", with: "")),
            parts[1].hasSuffix("%"), let saturation = Double(parts[1].dropLast()),
            parts[2].hasSuffix("%"), let lightness = Double(parts[2].dropLast())
        else { return nil }
        self.init(hue: hue, saturation: saturation / 100, lightness: lightness / 100)
    }

    /// The contrast of white text on this colour, from 1 to 21. Text wants at least 4.5.
    var contrastWithWhite: Double {
        func linear(_ channel: Double) -> Double {
            channel <= 0.03928 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        let luminance = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
        return 1.05 / (luminance + 0.05)
    }

    /// This colour, darkened only as far as white text on it needs. Agents' colours can be anything,
    /// yellow included.
    var readableUnderWhite: RGB {
        var rgb = self
        while rgb.contrastWithWhite < 4.5 {
            rgb = RGB(red: rgb.red * 0.96, green: rgb.green * 0.96, blue: rgb.blue * 0.96)
        }
        return rgb
    }

    init(hue: Double, saturation: Double, lightness: Double) {
        let s = min(max(saturation, 0), 1)
        let l = min(max(lightness, 0), 1)
        let h = (hue.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) / 360
        func channel(_ offset: Double) -> Double {
            let k = (offset + h * 12).truncatingRemainder(dividingBy: 12)
            return l - s * min(l, 1 - l) * max(-1, min(k - 3, 9 - k, 1))
        }
        self.init(red: channel(0), green: channel(8), blue: channel(4))
    }
}

extension Color {
    public init(hex: UInt32) {
        self.init(RGB(hex))
    }

    init(_ rgb: RGB) {
        self.init(.sRGB, red: rgb.red, green: rgb.green, blue: rgb.blue)
    }

    /// A colour that follows the system light/dark appearance.
    init(light: UInt32, dark: UInt32, lightOpacity: Double = 1, darkOpacity: Double = 1) {
        let lightRGB = RGB(light)
        let darkRGB = RGB(dark)
        #if canImport(AppKit)
            self.init(
                nsColor: NSColor(name: nil) { appearance in
                    let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    let rgb = isDark ? darkRGB : lightRGB
                    return NSColor(
                        srgbRed: rgb.red, green: rgb.green, blue: rgb.blue, alpha: isDark ? darkOpacity : lightOpacity)
                })
        #else
            self.init(
                uiColor: UIColor { traits in
                    let isDark = traits.userInterfaceStyle == .dark
                    let rgb = isDark ? darkRGB : lightRGB
                    return UIColor(
                        red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: isDark ? darkOpacity : lightOpacity)
                })
        #endif
    }
}

/// A switch in the system's own on colour (the Mac's accent, iPhone's green), with the pointing
/// hand. The app's ink tint would draw it near white in dark mode, where on and off look alike.
public struct SystemSwitchStyle: ToggleStyle {
    public func makeBody(configuration: Configuration) -> some View {
        #if os(macOS)
            Toggle(configuration).toggleStyle(.switch).tint(Color(nsColor: .controlAccentColor)).clickable()
        #else
            Toggle(configuration).toggleStyle(.switch).tint(.green)
        #endif
    }
}

extension ToggleStyle where Self == SystemSwitchStyle {
    public static var systemSwitch: SystemSwitchStyle { SystemSwitchStyle() }
}

extension View {
    /// A text field's cursor and selected text in the system's own blue (the Mac's accent). A field
    /// takes both from the tint, and the app's ink tint would draw selection grey in dark mode. Every
    /// field and text editor needs it, alerts' too: `scripts/check-text-tint.sh`.
    /// `hidesCursor` clears the caret, for a field whose words are still to come.
    public func textInputTint(hidesCursor: Bool = false) -> some View {
        #if os(macOS)
            tint(hidesCursor ? .clear : Color(nsColor: .controlAccentColor))
        #else
            tint(hidesCursor ? .clear : .blue)
        #endif
    }

    /// In a conversation's column (`Theme.columnWidth` at the zoom), `margin` from the sides: its
    /// messages, and the message box and cards under them, so their edges line up.
    func inConversationColumn(margin: CGFloat) -> some View {
        zoomedFrame(maxWidth: Theme.columnWidth).padding(.horizontal, margin)
    }

    /// Liquid Glass behind a view that holds a text field, instead of `glassEffect` around it. On the
    /// Mac, glass draws what it holds vibrant, and in dark mode that turns a field's blue selection
    /// near white behind the white words: Find's words became a white block after Return.
    func glassBehind(_ glass: Glass = .regular, in shape: some Shape) -> some View {
        #if os(macOS)
            background { shape.fill(.clear).glassEffect(glass, in: shape) }
        #else
            glassEffect(glass, in: shape)
        #endif
    }
}
