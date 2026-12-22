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
                        Button("Use On-device") { Task { await useOnDevice() } }
                            .buttonStyle(.clickable(.glass))
                            .accessibilityHint(Text("Goes on with this device's speech"))
                    }
                }
                .padding(16)
            } else if let panel {
                Divider().overlay(Theme.border)
                switch panel {
                case .settings:
                    CallSettingsPanel(
                        live: call is LiveCall, gateway: call is GatewayCall, liveStatus: liveStatus,
                        languageChanged: { (call as? VoiceCall)?.languageChanged() },
                        engineChanged: { Task { await restart() } })
                case .transcript: TranscriptPanel(call: call, agentName: contact.name)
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
        .task { await begin() }
        // The call has the microphone: nothing is read aloud until it ends.
        .onAppear { ReadAloud.shared.callStarted() }
        .onDisappear {
            call.end()
            ReadAloud.shared.callEnded()
        }
        // A call doesn't go on in the background.
        .onChange(of: scenePhase) { _, phase in if phase == .background { hangUp() } }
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
        call = VoiceCall(thread: call.thread)
        await begin()
    }

    /// The gateway failed this call: go on with this device's speech, leaving the setting as it is.
    private func useOnDevice() async {
        call.end()
        engineProblem = nil
        call = VoiceCall(thread: call.thread)
        await call.start()
    }

    private var status: String {
        switch call.phase {
        case .starting: String(localized: "Connecting")
        case .listening: call.muted ? String(localized: "Muted") : String(localized: "Listening")
        case .thinking:
            call.thread.approvals.isEmpty && call.thread.secrets.isEmpty
                ? String(localized: "Thinking") : String(localized: "Needs your OK in the chat")
        case .speaking: String(localized: "\(contact.name) is speaking")
        case .ended: String(localized: "Call ended")
        case .failed(let message): message
        }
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

/// The engine, and for on-device calls voice, speed and language; kept between calls.
private struct CallSettingsPanel: View {
    /// The call runs on GPT-Live, whose voice is set on the gateway.
    let live: Bool
    /// The call runs on the gateway's own speech, set up in Hermes.
    let gateway: Bool
    let liveStatus: VoiceLiveStatus?
    let languageChanged: () -> Void
    let engineChanged: () -> Void
    @AppStorage(CallSettings.engineKey) private var engine = ""
    @AppStorage(CallSettings.voiceKey) private var voice = ""
    @AppStorage(CallSettings.speedKey) private var speed = 1.0
    @AppStorage(CallSettings.languageKey) private var language = ""

    var body: some View {
        VStack(spacing: 4) {
            row("Engine") {
                Picker("Engine", selection: $engine) {
                    Text("Automatic").tag("")
                    Text("On-device").tag("apple")
                    Text("Gateway").tag(CallSettings.gateway)
                    Text("GPT-Live").tag("gpt-live")
                }
                .clickable()
            }
            if gateway {
                Text(
                    "Set voice, speed and language in Hermes. Its provider may charge you."
                )
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 4)
            } else if live {
                HStack {
                    Text("Voice")
                        .scaledFont(size: 14.5)
                        .foregroundStyle(Theme.ink)
                    Spacer()
                    Text(liveStatus.map { "\($0.voice) · \($0.model)" } ?? "")
                        .scaledFont(size: 13.5)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .zoomedFrame(minHeight: 40)
                Text("Voice set on the gateway. OpenAI bills by the minute.")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 4)
            } else {
                appleRows
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .onChange(of: language) {
            voice = ""
            languageChanged()
        }
        .onChange(of: engine) { engineChanged() }
    }

    @ViewBuilder private var appleRows: some View {
        row("Voice") {
            Picker("Voice", selection: $voice) {
                Text("Best available").tag("")
                ForEach(CallSettings.voices(for: CallSettings.language), id: \.identifier) { voice in
                    Text(voice.name).tag(voice.identifier)
                }
            }
            .clickable()
        }
        row("Speed") {
            Picker("Speed", selection: $speed) {
                ForEach(CallSettings.speeds, id: \.self) { speed in
                    Text(speed.formatted(.number.precision(.fractionLength(0...2))) + "×").tag(speed)
                }
            }
            .clickable()
        }
        row("Language") {
            Picker("Language", selection: $language) {
                Text("Automatic").tag("")
                ForEach(CallSettings.languages, id: \.identifier) { locale in
                    Text(CallSettings.name(of: locale)).tag(locale.identifier)
                }
            }
            .clickable()
        }
    }

    /// The title and its menu side by side, or the menu under the title when they don't fit
    /// (large text on a small phone): the bar doesn't grow past the width it's offered.
    private func row(_ title: LocalizedStringKey, @ViewBuilder picker: () -> some View) -> some View {
        let label = Text(title).scaledFont(size: 14.5).foregroundStyle(Theme.ink)
        let menu = picker().labelsHidden().pickerStyle(.menu).fixedSize()
        return ViewThatFits(in: .horizontal) {
            HStack {
                label
                Spacer()
                menu
            }
            VStack(alignment: .leading, spacing: 2) {
                label
                menu
            }
        }
        .zoomedFrame(minHeight: 40)
    }
}

/// What was said in this call, newest at the bottom, with your words still being recognised.
private struct TranscriptPanel: View {
    let call: any CallEngine
    let agentName: String

    var body: some View {
        Group {
            if call.transcript.isEmpty, call.heard.isEmpty {
                Text("Nothing said yet")
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.secondaryInk)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(call.transcript) { line in
                            row(line.fromYou ? String(localized: "You") : agentName, line.text)
                        }
                        if !call.heard.isEmpty {
                            row(String(localized: "You"), call.heard).opacity(0.6)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 12)
                }
                .thinScroller()
                .defaultScrollAnchor(.bottom)
                .frame(maxHeight: 220)
            }
        }
    }

    private func row(_ who: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(who)
                .scaledFont(size: 12, weight: .semibold)
                .foregroundStyle(Theme.secondaryInk)
            Text(text)
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
