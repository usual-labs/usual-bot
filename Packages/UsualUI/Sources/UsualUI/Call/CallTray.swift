import HermesKit
import SwiftUI

/// The Mac's call: a tray in the message box's own glass, above its row, so the chat moves up by
/// its height and nothing covers it (`MessageBox.tray`). The Bot's picture over `+`, its voice,
/// the call's time, then settings, mute and End over Send. A hearing notice or a failure is a line
/// above the row. No transcript: the call's words are in the chat. The iPhone keeps `CallBar`.
struct CallTray: View {
    let contact: Contact
    let end: () -> Void
    /// Where a call that came up leaves its line (`ChatThread.addVoiceCall`).
    let ended: (Int) -> Void
    @State private var session: CallSession
    @State private var settingsOpen = false
    /// Your loudness, newest last, as many as the row could show.
    @State private var heard: [Double] = []
    /// The line's last height, for it to shrink from as it goes (`Reveal`).
    @State private var lineHeight: CGFloat = 0
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.voiceLive) private var voiceLive
    @Environment(\.transcriber) private var transcriber
    @Environment(\.speaker) private var speaker
    @Environment(\.composerButtonSize) private var buttonSize
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    init(contact: Contact, thread: ChatThread, end: @escaping () -> Void) {
        self.init(
            contact: contact, session: CallSession(thread: thread, profile: contact.details?.profile ?? contact.id),
            end: end, ended: { thread.addVoiceCall(seconds: $0) })
    }

    /// A call on `engine` as it is: for tests and `CallShow`, which mustn't reach a microphone.
    init(
        contact: Contact, engine: any CallEngine, end: @escaping () -> Void = {},
        ended: @escaping (Int) -> Void = { _ in }
    ) {
        self.init(contact: contact, session: CallSession(engine: engine), end: end, ended: ended)
    }

    private init(contact: Contact, session: CallSession, end: @escaping () -> Void, ended: @escaping (Int) -> Void) {
        self.contact = contact
        self.end = end
        self.ended = ended
        _session = State(initialValue: session)
    }

    private var call: any CallEngine { session.call }

    /// Around the row's 28 pt controls, as around the box's: a 44 pt band.
    private var inset: CGFloat { Theme.zoomed(8, for: dynamicTypeSize) }

    var body: some View {
        VStack(spacing: 0) {
            // The notice's height comes as the tray's does, so the chat moves with it.
            Reveal(progress: line == nil ? 0 : 1, held: lineHeight) {
                if let line {
                    VStack(spacing: 0) {
                        lineView(line)
                        Hairline()
                    }
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { lineHeight = $0 }
                    .transition(.opacity)
                }
            }
            row
        }
        // GPT-Live's media runs in a web view that has to be on screen.
        .background {
            if let live = call as? LiveCall { LiveCallHost(webView: live.webView) }
        }
        .animation(.smooth(duration: 0.25), value: line)
        .task {
            session.services = .init(voiceLive: voiceLive, transcriber: transcriber, speaker: speaker)
            if !(await session.begin()) { settingsOpen = true }
        }
        // The call has the microphone: nothing is read aloud until it ends.
        .onAppear { ReadAloud.shared.callStarted() }
        // However it ends (End, ⇧⌘H, another chat, the window closing): a call that came up
        // leaves its line in the chat it was in.
        .onDisappear {
            if let seconds = session.hangUp(at: .now) { ended(seconds) }
            ReadAloud.shared.callEnded()
        }
        // A call doesn't go on in the background.
        .onChange(of: scenePhase) { _, phase in if phase == .background { hangUp() } }
        .onChange(of: session.hearing?.notice) { _, notice in
            guard let notice else { return }
            AccessibilityNotification.Announcement(notice.text(gateway: call is GatewayCall)).post()
        }
        .onChange(of: call.phase) { _, phase in session.phaseChanged(phase, at: .now) }
        .onChange(of: session.state) { _, state in Trace.event("call.state", "state=\(state)") }
        .onChange(of: call.levels) { _, levels in
            heard.append(call.phase == .listening && !call.muted ? levels.last ?? 0 : 0)
            if heard.count > 200 { heard.removeFirst(heard.count - 200) }
        }
    }

    private var row: some View {
        // Never wider than it's offered (`CallBarRow`): the dots give way, then the avatar.
        CallBarRow(
            roomy: .init(leading: inset, trailing: inset, gap: Theme.zoomed(12, for: dynamicTypeSize), buttonGap: inset)
        ) {
            AgentAvatar(contact: still, size: MessageBoxMetrics.buttonSize).hidesWhenSqueezed().callBarRole(.avatar)
            TrayVoice(look: voiceLook, heard: heard, tint: voiceTint)
                .frame(idealWidth: 10_000, maxWidth: .infinity)
                .zoomedFrame(height: 26)
                .accessibilityElement()
                .accessibilityLabel(Text(session.status(agentName: contact.name)))
                .callBarRole(.dots)
            TrayTimer(clock: session.clock, connecting: call.phase == .starting && session.problem == nil)
                .callBarRole(.pill)
            TrayButton(
                systemImage: "gearshape", label: String(localized: "Call settings"),
                look: settingsOpen ? .selected : .plain
            ) { settingsOpen.toggle() }
            .popover(isPresented: $settingsOpen, arrowEdge: .top) { settings }
            .callBarRole(.button)
            TrayButton(
                systemImage: call.muted ? "mic.slash" : "mic",
                label: call.muted ? String(localized: "Unmute") : String(localized: "Mute"),
                look: call.muted ? .on : .plain
            ) { session.call.muted.toggle() }
            .accessibilityAddTraits(call.muted ? .isSelected : [])
            .callBarRole(.button)
            TrayButton(
                systemImage: "phone.down.fill", label: String(localized: "End call"), look: .end, shortcut: "⇧⌘H",
                action: hangUp
            )
            // Not Esc, which also closes menus and cancels a reply: a missed one would hang up.
            .keyboardShortcut("h", modifiers: [.command, .shift])
            .callBarRole(.button)
        }
        .padding(.vertical, inset)
    }

    /// Today's settings, unchanged, from the gear.
    private var settings: some View {
        CallSettingsPanel(
            live: call is LiveCall, gateway: call is GatewayCall, liveStatus: session.liveStatus,
            languageChanged: { (call as? VoiceCall)?.languageChanged() },
            engineChanged: { Task { await session.restart() } }
        )
        // Wide enough for Language's pop-up beside its name, as in the iPhone's bar.
        .frame(width: 360)
    }

    /// What the line above the row says: a failure first, else what the call can't hear.
    enum Line: Equatable {
        case problem(String)
        case notice(CallWatch.Notice)
    }

    private var line: Line? {
        if let problem = session.problem { return .problem(problem) }
        return session.hearing?.notice.map(Line.notice)
    }

    private func lineView(_ line: Line) -> some View {
        VStack(spacing: 10) {
            Text(text(of: line))
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
            // Nothing falls back on its own: you chose where your voice goes.
            if call is GatewayCall {
                Button("Use On-device") { Task { await session.useOnDevice() } }
                    .buttonStyle(.clickable(.glass))
                    .accessibilityHint(Text("Goes on with this device's speech"))
            } else if offersGateway(for: line) {
                Button("Use Gateway") { Task { await session.useGateway() } }
                    .buttonStyle(.clickable(.glass))
                    .accessibilityHint(Text("Goes on with the Bot's speech on the gateway"))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func text(of line: Line) -> String {
        switch line {
        case .problem(let message): message
        case .notice(let notice): notice.text(gateway: call is GatewayCall)
        }
    }

    /// As the iPhone's bar: after a failure only back to where you came from; for a notice
    /// wherever the gateway can hear.
    private func offersGateway(for line: Line) -> Bool {
        switch line {
        case .problem: call is VoiceCall && session.cameFromGateway
        case .notice: transcriber != nil && speaker != nil
        }
    }

    private var voiceLook: TrayVoice.Look {
        switch call.phase {
        case .starting: session.problem == nil ? .connecting : .flat
        case .failed, .ended: .flat
        case _ where call.muted: .muted
        case .listening: .listening
        case .thinking: .quiet
        case .speaking: .speaking
        }
    }

    private var still: Contact {
        var copy = contact
        copy.activity = .idle
        return copy
    }

    /// The Bot's colour, as far towards ink as 4.5:1 on the tray needs.
    private var voiceTint: Color {
        let style = AvatarStyle(seed: contact.id, paletteCount: Theme.agentColors.count)
        let rgb = contact.tint.flatMap(RGB.init(css:)) ?? Theme.agentColors[style.paletteIndex]
        return Color(light: rgb.readable(on: RGB(0xE8E8E8)).hex, dark: rgb.readable(on: RGB(0x262626)).hex)
    }

    private func hangUp() {
        call.end()
        end()
    }
}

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
/// A child taken away is gone at once, even with a transition, so `held`, its last height, is
/// what shrinks.
struct Reveal: Layout {
    var progress: CGFloat
    var held: CGFloat = 0

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width
        let heights = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)).height }
        return CGSize(width: width ?? 0, height: (heights.max() ?? held) * progress)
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

/// The call's time in a capsule as wide as "Connecting…", so nothing moves when the call comes up.
struct TrayTimer: View {
    let clock: CallClock
    let connecting: Bool
    @Environment(\.composerButtonSize) private var height

    var body: some View {
        TimelineView(.periodic(from: clock.connectedAt ?? .now, by: 1)) { context in
            let seconds = clock.seconds(at: context.date)
            ZStack {
                Text("Connecting…").hidden()
                Text(Self.text(seconds: seconds, connecting: connecting))
                    .foregroundStyle(seconds == nil ? Theme.secondaryInk : Theme.ink)
            }
            .scaledFont(size: 13, weight: .medium)
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 12)
            .frame(height: height)
            .background(Capsule().fill(TrayButton.fill))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Self.spoken(seconds: seconds, connecting: connecting))
        }
    }

    /// A call that failed before it connected reads 0:00, not "Connecting…" it isn't doing.
    static func text(seconds: Int?, connecting: Bool) -> String {
        if let seconds { return CallClock.text(seconds) }
        return connecting ? String(localized: "Connecting…") : CallClock.text(0)
    }

    static func spoken(seconds: Int?, connecting: Bool) -> String {
        if let seconds { return String(localized: "Call time, \(CallClock.spoken(seconds))") }
        return connecting ? String(localized: "Connecting") : String(localized: "Not connected")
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
            let x = size.width - dot - CGFloat(age) * pitch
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
        case plain, selected, on, end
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
                .frame(width: size, height: size)
                .background(Circle().fill(fill))
                .contentShape(Circle())
        }
        .buttonStyle(.bare)
        .tip(label, shortcut: shortcut.map { TipShortcut(verbatim: $0).spoken() })
        .accessibilityLabel(Text(label))
    }

    private var fill: Color {
        switch look {
        case .plain: Self.fill
        case .selected: Self.selectedFill
        case .on: Theme.primary
        case .end: Self.endFill
        }
    }

    private var ink: Color {
        switch look {
        case .plain, .selected: Theme.ink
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
