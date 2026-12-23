import AVFoundation
import HermesKit
import SwiftUI

/// The call, as a glass bar over the top of the chat (the conversation keeps scrolling behind
/// it): the agent, its voice as dots, settings, transcript, mute and end. Settings and the
/// transcript open as a panel inside the bar. The engine is on-device speech (`VoiceCall`),
/// GPT-Live (`LiveCall`) or the Bot's own speech on the gateway (`GatewayCall`), as the settings
/// or the agent's gateway choose.
struct CallBar: View {
    let contact: Contact
    let end: () -> Void
    @State private var call: any CallEngine
    @State private var panel: Panel?
    /// Whether GPT-Live can run for this agent; `nil` until the gateway answers.
    @State private var liveStatus: VoiceLiveStatus?
    /// Set when the chosen engine can't run, e.g. GPT-Live without an OpenAI key on the gateway.
    @State private var engineProblem: String?
    /// The engine was switched from Gateway on the bar: if On-device can't start, it offers the
    /// way back.
    @State private var cameFromGateway = false
    /// The cards already in the chat when this call's words went: only a new one is waiting on
    /// this call. `nil` outside a turn's thinking and for the moment it starts, until
    /// `onChange(of: call.phase)` takes it: that runs after the state has changed, and a stale or
    /// empty set read the chat's old cards as new (`waiting-on-card` for a few ms at every turn).
    @State private var cardsBefore: Set<String>?
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.voiceLive) private var voiceLive
    @Environment(\.transcriber) private var transcriber
    @Environment(\.speaker) private var speaker

    enum Panel {
        case settings, transcript
    }

    /// Whether the call picks its engine from the settings as it starts; not for one handed in.
    private let picksEngine: Bool

    init(contact: Contact, thread: ChatThread, end: @escaping () -> Void) {
        self.contact = contact
        self.end = end
        picksEngine = true
        _call = State(initialValue: VoiceCall(thread: thread))
    }

    /// A call on `engine` as it is, with `panel` open: for tests, which mustn't reach a microphone.
    init(contact: Contact, engine: any CallEngine, panel: Panel? = nil, end: @escaping () -> Void = {}) {
        self.contact = contact
        self.end = end
        picksEngine = false
        _call = State(initialValue: engine)
        _panel = State(initialValue: panel)
    }

    var body: some View {
        VStack(spacing: 0) {
            // Never wider than it's offered (`CallBarRow`): the dots give way first.
            CallBarRow(roomy: .init(leading: 18, trailing: 10, gap: Self.gap)) {
                AgentAvatar(contact: still, size: 40).hidesWhenSqueezed().callBarRole(.avatar)
                VoiceDots(levels: call.levels, speaking: call.phase == .speaking, tint: tint)
                    .accessibilityElement()
                    .accessibilityLabel(Text(status))
                    .callBarRole(.dots)
                CallBarButton(
                    systemImage: "gearshape", label: String(localized: "Call settings"), active: panel == .settings
                ) { toggle(.settings) }
                .callBarRole(.button)
                CallBarButton(
                    systemImage: "ellipsis.bubble", label: String(localized: "Transcript"), active: panel == .transcript
                ) { toggle(.transcript) }
                .callBarRole(.button)
                CallBarButton(
                    systemImage: call.muted ? "mic.slash" : "mic",
                    label: call.muted ? String(localized: "Unmute") : String(localized: "Mute"), active: call.muted
                ) { call.muted.toggle() }
                .callBarRole(.button)
                CallBarButton(
                    systemImage: "phone.down.fill", label: String(localized: "End call"), active: false,
                    role: .destructive, shortcut: "⇧⌘H", action: hangUp
                )
                // Not Esc, which also closes menus and cancels a reply: a missed one would hang up.
                .keyboardShortcut("h", modifiers: [.command, .shift])
                .callBarRole(.button)
            }
            .padding(.vertical, 10)

            if let problem {
                Divider().overlay(Theme.border)
                VStack(spacing: 10) {
                    Text(problem)
                        .scaledFont(size: 13.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                    // Nothing falls back on its own: you chose where your voice goes.
                    if call is GatewayCall {
                        useOnDeviceButton
                    } else if call is VoiceCall, cameFromGateway {
                        useGatewayButton
                    }
                }
                .padding(16)
            } else {
                if let notice = hearing?.notice {
                    Divider().overlay(Theme.border)
                    noticeLine(notice, last: panel == nil)
                }
                if let panel {
                    Divider().overlay(Theme.border)
                    panelView(panel)
                }
            }
        }
        // GPT-Live's media runs in a web view that has to be on screen.
        .background {
            if let live = call as? LiveCall { LiveCallHost(webView: live.webView) }
        }
        // The width offered, up to 680, whatever a panel's contents would like.
        .zoomedFrame(minWidth: 0, maxWidth: 680)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 30))
        .padding(.horizontal, 16)
        .animation(.smooth(duration: 0.2), value: panel)
        .animation(.smooth(duration: 0.2), value: hearing?.notice)
        .task { await begin() }
        // The call has the microphone: nothing is read aloud until it ends.
        .onAppear { ReadAloud.shared.callStarted() }
        .onDisappear {
            call.end()
            ReadAloud.shared.callEnded()
        }
        // A call doesn't go on in the background.
        .onChange(of: scenePhase) { _, phase in if phase == .background { hangUp() } }
        .onChange(of: hearing?.notice) { _, notice in
            guard let notice else { return }
            AccessibilityNotification.Announcement(notice.text(gateway: call is GatewayCall)).post()
        }
        .onChange(of: call.phase) { _, phase in
            cardsBefore = phase == .thinking ? cards : nil
        }
        .onChange(of: state) { _, state in Trace.event("call.state", "state=\(state)") }
    }

    private var useOnDeviceButton: some View {
        Button("Use On-device") { Task { await useOnDevice() } }
            .buttonStyle(.clickable(.glass))
            .accessibilityHint(Text("Goes on with this device's speech"))
    }

    private var useGatewayButton: some View {
        Button("Use Gateway") { Task { await useGateway() } }
            .buttonStyle(.clickable(.glass))
            .accessibilityHint(Text("Goes on with the Bot's speech on the gateway"))
    }

    /// The call is up but hasn't heard you: what's wrong, what to do, and the other engine where
    /// it would help. The call goes on. Backed, so the chat showing through the glass doesn't
    /// take the text under 4.5:1; `last` when it's the bar's bottom.
    private func noticeLine(_ notice: CallWatch.Notice, last: Bool) -> some View {
        VStack(spacing: 10) {
            Text(notice.text(gateway: call is GatewayCall))
                .scaledFont(size: 13.5)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            if call is GatewayCall {
                useOnDeviceButton
            } else if transcriber != nil, speaker != nil {
                useGatewayButton
            }
        }
        // As far from the divider to the text as from the button to the bar's edge.
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 16)
        .background(
            Theme.pane.opacity(0.9),
            in: UnevenRoundedRectangle(
                bottomLeadingRadius: last ? 30 : 0, bottomTrailingRadius: last ? 30 : 0, style: .continuous))
    }

    @ViewBuilder private func panelView(_ panel: Panel) -> some View {
        switch panel {
        case .settings:
            CallSettingsPanel(
                live: call is LiveCall, gateway: call is GatewayCall, liveStatus: liveStatus,
                languageChanged: { (call as? VoiceCall)?.languageChanged() },
                engineChanged: { Task { await restart() } })
        case .transcript: TranscriptPanel(call: call, agentName: contact.name)
        }
    }

    #if os(macOS)
        private static let gap: CGFloat = 12
    #else
        private static let gap: CGFloat = 8
    #endif

    private var still: Contact {
        var copy = contact
        copy.activity = .idle
        return copy
    }

    private var tint: Color {
        contact.tintColor(style: AvatarStyle(seed: contact.id, paletteCount: Theme.agentPalette.count))
    }

    private var problem: String? {
        if let engineProblem { return engineProblem }
        if case .failed(let message) = call.phase { return message }
        return nil
    }

    private var profile: String { contact.details?.profile ?? contact.id }

    /// Picks the engine (`CallSettings.resolve`) and starts the call.
    private func begin() async {
        guard picksEngine else { return await call.start() }
        let choice = CallSettings.engine
        if choice != "apple", choice != CallSettings.gateway, let voiceLive {
            liveStatus = try? await voiceLive.status(profile: profile)
        }
        switch CallSettings.resolve(choice: choice, status: liveStatus) {
        case .onDevice: break
        case .gptLive:
            if let voiceLive { call = LiveCall(thread: call.thread, profile: profile, service: voiceLive) }
        case .gateway:
            if let transcriber, let speaker {
                call = GatewayCall(thread: call.thread, profile: profile, transcriber: transcriber, speaker: speaker)
            }
        case .unavailable(let problem):
            engineProblem = problem
            panel = .settings
            return
        }
        await call.start()
    }

    /// The engine setting changed: end this call and start one with the new engine.
    private func restart() async {
        call.end()
        engineProblem = nil
        cameFromGateway = false
        call = VoiceCall(thread: call.thread)
        await begin()
    }

    /// The gateway failed or can't hear you: go on with this device's speech, leaving the setting
    /// as it is.
    private func useOnDevice() async {
        cameFromGateway = call is GatewayCall
        call.end()
        engineProblem = nil
        call = VoiceCall(thread: call.thread)
        await call.start()
    }

    /// The recognizer hears no words: go on with the Bot's own speech-to-text, leaving the setting
    /// as it is. Only when you press it: your voice then leaves the device.
    private func useGateway() async {
        guard let transcriber, let speaker else { return }
        cameFromGateway = false
        call.end()
        engineProblem = nil
        call = GatewayCall(thread: call.thread, profile: profile, transcriber: transcriber, speaker: speaker)
        await call.start()
    }

    private var hearing: (any CallHearing)? { call as? any CallHearing }

    /// For VoiceOver: what the call is doing. Not drawn: the dots and buttons say it on screen.
    private var status: String {
        switch call.phase {
        case .starting: return String(localized: "Connecting")
        case .ended: return String(localized: "Call ended")
        case .failed(let message): return message
        // Muted says so whatever else is going on: nothing you say is heard.
        case _ where call.muted: return String(localized: "Muted")
        case .listening:
            switch hearing?.ear {
            case .hearing: return String(localized: "Hearing you")
            case .missed: return String(localized: "Didn't catch that")
            case .waiting, nil: return String(localized: "Listening")
            }
        case .thinking:
            return waitsOnCard ? String(localized: "Needs your OK in the chat") : String(localized: "Thinking")
        case .speaking: return String(localized: "\(contact.name) is speaking")
        }
    }

    /// The same, for the trace: never words.
    private var state: String {
        Self.state(phase: call.phase, muted: call.muted, ear: hearing?.ear, waitsOnCard: waitsOnCard)
    }

    static func state(phase: VoiceCall.Phase, muted: Bool, ear: CallEar?, waitsOnCard: Bool) -> String {
        switch phase {
        case .starting: return "connecting"
        case .ended: return "ended"
        case .failed: return "failed"
        case _ where muted: return "muted"
        case .listening:
            switch ear {
            case .hearing: return "hearing"
            case .missed: return "missed"
            case .waiting, nil: return "listening"
            }
        case .thinking: return waitsOnCard ? "waiting-on-card" : "thinking"
        case .speaking: return "speaking"
        }
    }

    private var cards: Set<String> {
        Set(call.thread.approvals.map { "a\($0.id)" } + call.thread.secrets.map { "s\($0.id)" })
    }

    private var waitsOnCard: Bool { Self.waitsOnCard(cards: cards, before: cardsBefore) }

    /// A card came up after this call's words went: the turn waits on it. Before the snapshot is
    /// taken (`before` is `nil`) nothing is new.
    static func waitsOnCard(cards: Set<String>, before: Set<String>?) -> Bool {
        guard let before else { return false }
        return !cards.subtracting(before).isEmpty
    }

    private func toggle(_ panel: Panel) {
        self.panel = self.panel == panel ? nil : panel
    }

    private func hangUp() {
        call.end()
        end()
    }
}

/// The voice as a row of dots: your loudness while listening, a gentle wave while the agent talks.
/// Under Reduce Motion the wave is a still raised row and loudness changes without easing.
private struct VoiceDots: View {
    let levels: [Double]
    let speaking: Bool
    let tint: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 15, paused: !speaking || reduceMotion)) { context in
            // As many as there's room for, the newest (`CallBarRow`).
            NewestDots(spacing: 4) {
                ForEach(levels.indices, id: \.self) { index in
                    Capsule()
                        .fill(tint.opacity(height(index, at: context.date) > 4 ? 1 : 0.55))
                        .frame(width: 4, height: height(index, at: context.date))
                }
            }
            .zoomedFrame(height: 26, alignment: .leading)
            .clipped()
            .animation(reduceMotion ? nil : .easeOut(duration: 0.1), value: levels)
        }
    }

    private func height(_ index: Int, at date: Date) -> CGFloat {
        if speaking {
            if reduceMotion { return 4 + 14 * 0.6 }
            let phase = date.timeIntervalSinceReferenceDate * 6 + Double(index) * 0.7
            return 4 + 14 * (0.5 + 0.5 * sin(phase))
        }
        return 4 + 22 * levels[index]
    }
}

/// The call's round glass buttons. One that's on (an open panel, mute) is filled with ink; End is
/// the system's red.
private struct CallBarButton: View {
    let systemImage: String
    let label: String
    let active: Bool
    var role: ButtonRole?
    /// Its keyboard shortcut, shown in the tooltip.
    var shortcut: String? = nil
    let action: () -> Void

    // The label's side; glass adds its padding around it, to 44 pt on the Mac and 40 on iPhone.
    #if os(macOS)
        private static let side: CGFloat = 36
    #else
        private static let side: CGFloat = 26
    #endif

    private var prominent: Bool { active || role == .destructive }

    var body: some View {
        Button(role: role, action: action) {
            Image(systemName: systemImage)
                .zoomedFont(size: 17, weight: .medium)
                .foregroundStyle(role == .destructive ? .white : active ? Theme.primaryInk : Theme.ink)
                .zoomedFrame(width: Self.side, height: Self.side)
                #if os(macOS)
                    // The system's glass button drew a pale disc in the window you're at, where white
                    // ink vanished in dark mode: glass of its own, as the chat bar's round buttons have.
                    .padding(prominent ? 0 : 4)
                    .contentShape(Circle())
                    .glassEffect(prominent ? .identity : .regular.interactive(), in: Circle())
                #endif
        }
        .modifier(Style(prominent: prominent, tint: role == .destructive ? .red : Theme.primary))
        .buttonBorderShape(.circle)
        .tip(label, shortcut: shortcut.map { TipShortcut(verbatim: $0).spoken() })
        .accessibilityLabel(Text(label))
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private struct Style: ViewModifier {
        let prominent: Bool
        let tint: Color

        func body(content: Content) -> some View {
            if prominent {
                content.buttonStyle(.clickable(.glassProminent)).tint(tint)
            } else {
                #if os(macOS)
                    content.buttonStyle(.clickable)
                #else
                    content.buttonStyle(.clickable(.glass))
                #endif
            }
        }
    }
}
