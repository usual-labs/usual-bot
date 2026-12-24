import HermesKit
import SwiftUI

/// The message box's sizes the tray lines up with.
enum MessageBoxMetrics {
    /// The round buttons, at actual size (`composerButtonSize` zooms it).
    static let buttonSize: CGFloat = 28
}

/// A 1 px rule across the box's glass, between the tray and what's under it.
struct Hairline: View {
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        Rectangle().fill(Theme.border).frame(height: 1 / displayScale).accessibilityHidden(true)
    }
}

/// Shows `progress` of its child's height, the bottom of it, as the box's glass grows up out of
/// the box: laid out again on each frame of an animation, so whatever measures the box (the room
/// the chat leaves for it) follows it frame by frame rather than take the end height at once.
/// Clip it (`clipped`), or the rest of the child draws over what's above. Its child stays while
/// what's in it comes and goes (`RevealSlot`): a child taken away has no height to shrink from.
struct Reveal: Layout {
    var progress: CGFloat

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width
        let heights = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)).height }
        return CGSize(width: width ?? 0, height: (heights.max() ?? 0) * progress)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for subview in subviews {
            let height = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
            subview.place(
                at: CGPoint(x: bounds.minX, y: bounds.maxY), anchor: .bottomLeading,
                proposal: ProposedViewSize(width: bounds.width, height: height))
        }
    }
}

/// What `Reveal` grows and shrinks: `content` when there is some, fading in and out in place at
/// the bottom, and after it's gone still its last height (`held`), for the glass to close over.
/// Under Reduce Motion nothing is held: the room goes in one step.
struct RevealSlot<Content: View>: View {
    let shows: Bool
    @ViewBuilder let content: Content
    @State private var held: CGFloat = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Reveal(progress: shows || reduceMotion ? 1 : 0) {
            ZStack(alignment: .bottom) {
                if shows {
                    content
                        .onGeometryChange(for: CGFloat.self, of: \.size.height) { held = $0 }
                        .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, minHeight: shows || reduceMotion ? 0 : held, alignment: .bottom)
        }
        .clipped()
    }
}

/// The call's time in a capsule as wide as "Connecting…", so nothing moves when the call comes up.
/// Offered less (a phone at the largest text), as wide as the time's digits: connecting, the
/// capsule keeps that room unseen and the sweep alone says it (`CallBarRow`).
struct TrayTimer: View {
    enum Showing: Equatable {
        case connecting, time, failed
    }

    let clock: CallClock
    let showing: Showing
    @Environment(\.composerButtonSize) private var height
    @Environment(\.trayMetrics) private var metrics

    var body: some View {
        TimelineView(.periodic(from: clock.connectedAt ?? .now, by: 1)) { context in
            let seconds = clock.seconds(at: context.date)
            let text = Self.text(seconds: seconds, showing: showing)
            // The first that fits the width offered: whole, else the digits alone.
            ViewThatFits(in: .horizontal) {
                capsule(text, seconds: seconds, room: String(localized: "Connecting…"))
                capsule(text, seconds: seconds, room: CallClock.text(seconds ?? 0))
                    .opacity(text == CallClock.text(seconds ?? 0) || showing == .failed ? 1 : 0)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Self.spoken(seconds: seconds, showing: showing))
        }
    }

    /// `text` in a capsule as wide as `room`, or as `text` where that's wider.
    private func capsule(_ text: String, seconds: Int?, room: String) -> some View {
        ZStack {
            Text(verbatim: room).hidden()
            Text(verbatim: text)
                .foregroundStyle(seconds == nil || showing == .failed ? Theme.secondaryInk : Theme.ink)
        }
        .scaledFont(size: metrics.timerFont, weight: .medium)
        .monospacedDigit()
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, 12)
        .frame(height: height)
        .background(Capsule().fill(TrayButton.fill))
        #if os(iOS)
            // Past this the time is taller than the box's largest buttons.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        #endif
    }

    /// A failed call has no time to show, connected or not: dashes, as wide as the time.
    static func text(seconds: Int?, showing: Showing) -> String {
        switch showing {
        case .failed: "–:––"
        case .connecting where seconds == nil: String(localized: "Connecting…")
        case .connecting, .time: CallClock.text(seconds ?? 0)
        }
    }

    static func spoken(seconds: Int?, showing: Showing) -> String {
        switch showing {
        case .failed: String(localized: "Call failed")
        case .connecting where seconds == nil: String(localized: "Connecting")
        case .connecting, .time: String(localized: "Call time, \(CallClock.spoken(seconds ?? 0))")
        }
    }
}

/// The voice across the tray, newest at the right: your loudness as bars, the Bot's voice as
/// bars, dots while quiet or thinking, grey dots when muted or failed, and a sweep while it
/// connects. Under Reduce Motion the Bot's voice is a still raised row and the sweep stands in the
/// middle.
struct TrayVoice: View {
    enum Look: Equatable {
        case connecting, quiet, listening, speaking, muted, flat
    }

    let look: Look
    let heard: [Double]
    let tint: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    static let grey = Color(light: 0x5C5C5C, dark: 0x8A8A8A)
    private static let dot: CGFloat = 4
    private static let pitch: CGFloat = 8

    private var moves: Bool { !reduceMotion && (look == .connecting || look == .speaking) }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !moves)) { context in
            Canvas { canvas, size in
                let scale = Theme.zoomed(1, for: dynamicTypeSize)
                if look == .connecting {
                    sweep(in: canvas, size: size, at: context.date, scale: scale)
                } else {
                    bars(in: canvas, size: size, at: context.date, scale: scale)
                }
            }
        }
    }

    private func sweep(in canvas: GraphicsContext, size: CGSize, at date: Date, scale: CGFloat) {
        let track = CGRect(x: 0, y: size.height / 2 - scale, width: size.width, height: 2 * scale)
        canvas.fill(Path(roundedRect: track, cornerRadius: scale), with: .color(Theme.border))
        let segment = min(96 * scale, size.width)
        let fraction: CGFloat =
            reduceMotion ? 0.5 : CGFloat(date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.2) / 1.2)
        let x = reduceMotion ? (size.width - segment) / 2 : fraction * (size.width + segment) - segment
        var glow = canvas
        glow.clip(to: Path(CGRect(origin: .zero, size: size)))
        glow.addFilter(.shadow(color: tint.opacity(0.8), radius: 4 * scale))
        let bright = CGRect(x: x, y: size.height / 2 - 1.5 * scale, width: segment, height: 3 * scale)
        glow.fill(Path(roundedRect: bright, cornerRadius: 1.5 * scale), with: .color(tint))
    }

    private func bars(in canvas: GraphicsContext, size: CGSize, at date: Date, scale: CGFloat) {
        let dot = Self.dot * scale
        let pitch = Self.pitch * scale
        let count = max(0, Int((size.width + pitch - dot) / pitch))
        let colour = look == .muted || look == .flat ? Self.grey : tint
        let step = Int(date.timeIntervalSinceReferenceDate * 12)
        // iPhone: what's left of the slot goes half to each side, so the gaps to the picture and to
        // the time match (16 and 12 pt, they were). The Mac's stay at the right, as they were.
        #if os(iOS)
            let right = max(0, size.width - CGFloat(count) * pitch + pitch - dot) / 2
        #else
            let right: CGFloat = 0
        #endif
        for index in 0..<count {
            // From the right: 0 is the newest.
            let age = count - 1 - index
            let level: Double =
                switch look {
                case .listening: heard.count > age ? heard[heard.count - 1 - age] : 0
                case .speaking: reduceMotion ? 0.47 : Self.syllable(step - age)
                default: 0
                }
            let height = min(max(dot, (4 + 18 * level) * scale), 22 * scale)
            let x = size.width - right - dot - CGFloat(age) * pitch
            let rect = CGRect(x: x, y: (size.height - height) / 2, width: dot, height: height)
            canvas.fill(Path(roundedRect: rect, cornerRadius: dot / 2), with: .color(colour))
        }
    }

    /// A made-up voice, 0…1 for bar `n`: syllables of a few bars, with breaths between some.
    static func syllable(_ n: Int) -> Double {
        func noise(_ value: Int) -> Double {
            let x = sin(Double(value) * 12.9898) * 43758.5453
            return x - x.rounded(.down)
        }
        let length = 4
        let group = Int((Double(n) / Double(length)).rounded(.down))
        guard noise(group) > 0.25 else { return 0 }
        let within = Double(n - group * length) + 0.5
        let shape = sin(.pi * within / Double(length))
        return (0.35 + 0.65 * noise(group &+ 101)) * shape * (0.75 + 0.25 * noise(n &+ 7))
    }
}

/// The tray's round buttons: the message box's grey circle, the selected grey while the settings
/// are open, filled with ink while on (mute), and End in a red white reads on.
struct TrayButton: View {
    enum Look {
        /// `off`: nothing to do now, such as Mute on a call that failed.
        case plain, selected, on, end, off
    }

    let systemImage: String
    let label: String
    let look: Look
    var shortcut: String? = nil
    let action: () -> Void
    @Environment(\.composerButtonSize) private var size

    /// The box's own grey (`BareButtonStyle`).
    #if os(macOS)
        static let fill = Color(nsColor: .quaternaryLabelColor)
    #else
        static let fill = Color(uiColor: .secondarySystemFill)
    #endif
    static let selectedFill = Color(light: 0xB6B6B6, dark: 0x4A4A4A)
    /// `Theme.danger`'s light value in both looks: white on it is 6.6:1, on the system's red about 3.5.
    static let endFill = Color(hex: 0xB42318)

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: size * (look == .end ? 19 : 14) / 28, weight: .medium))
                .foregroundStyle(ink)
                // The handset's ink sits 1 pt below the symbol's centre at 19 pt (measured,
                // December 2026): raised to the circle's.
                .offset(y: look == .end ? -size / 28 : 0)
                .frame(width: size, height: size)
                .background(Circle().fill(fill))
                .contentShape(Circle())
        }
        .buttonStyle(.bare)
        .disabled(look == .off)
        .tip(label, shortcut: shortcut.map { TipShortcut(verbatim: $0).spoken() })
        .accessibilityLabel(Text(label))
    }

    private var fill: Color {
        switch look {
        case .plain, .off: Self.fill
        case .selected: Self.selectedFill
        case .on: Theme.primary
        case .end: Self.endFill
        }
    }

    private var ink: Color {
        switch look {
        case .plain, .selected: Theme.ink
        case .off: Theme.secondaryInk.opacity(0.5)
        case .on: Theme.primaryInk
        case .end: .white
        }
    }
}

extension RGB {
    /// The relative luminance, for contrast.
    fileprivate var luminance: Double {
        func linear(_ channel: Double) -> Double {
            channel <= 0.03928 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
    }

    func contrast(with other: RGB) -> Double {
        let (light, dark) = (max(luminance, other.luminance), min(luminance, other.luminance))
        return (light + 0.05) / (dark + 0.05)
    }

    /// This colour moved towards white on a dark `ground`, or black on a light one, only as far as
    /// 4.5:1 needs.
    func readable(on ground: RGB) -> RGB {
        var rgb = self
        let lighten = ground.luminance < 0.18
        var steps = 0
        while rgb.contrast(with: ground) < 4.5, steps < 60 {
            rgb =
                lighten
                ? RGB(
                    red: rgb.red + (1 - rgb.red) * 0.05, green: rgb.green + (1 - rgb.green) * 0.05,
                    blue: rgb.blue + (1 - rgb.blue) * 0.05)
                : RGB(red: rgb.red * 0.95, green: rgb.green * 0.95, blue: rgb.blue * 0.95)
            steps += 1
        }
        return rgb
    }

    var hex: UInt32 {
        func byte(_ channel: Double) -> UInt32 { UInt32((min(max(channel, 0), 1) * 255).rounded()) }
        return byte(red) << 16 | byte(green) << 8 | byte(blue)
    }
}
