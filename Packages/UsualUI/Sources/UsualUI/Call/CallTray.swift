import HermesKit
import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// The call: a tray in the message box's own glass, above its row, so the chat moves up by its
/// height and nothing covers it (`MessageBox.tray`). The Bot's picture over `+`, its voice, the
/// call's time, then settings, mute and End over Send. A hearing notice or a failure is a line
/// above the row. No transcript: the call's words are in the chat. The settings are a pop-up over
/// the box on the Mac and a sheet on iPhone, where a pop-up over the box would cover the chat.
struct CallTray: View {
    /// The call's own Bot, kept as it started: a chat switch builds the tray again for the next
    /// chat before it goes, and the tray going shows the call's Bot until it's gone.
    @State private var contact: Contact
    let end: () -> Void
    @State private var session: CallSession
    @State private var settingsOpen = false
    /// VoiceOver goes into the settings as they open and back to the gear as they close.
    @AccessibilityFocusState private var voiceOver: Focus?
    private enum Focus: Hashable { case gear, settings }
    /// Your loudness, newest last, as many as the row could show.
    @State private var heard: [Double] = []
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.callLinkHold) private var callLinkHold
    @Environment(\.voiceLive) private var voiceLive
    @Environment(\.transcriber) private var transcriber
    @Environment(\.speaker) private var speaker
    @Environment(\.composerButtonSize) private var buttonSize
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.trayPopUp) private var popUp
    @Environment(\.trayMetrics) private var metrics
    #if os(macOS)
        @State private var gearView = ViewProbe.Box()
        @State private var settingsView = ViewProbe.Box()
        @State private var trayView = ViewProbe.Box()
    #endif

    init(contact: Contact, thread: ChatThread, end: @escaping () -> Void) {
        self.init(
            contact: contact, session: CallSession(thread: thread, profile: contact.details?.profile ?? contact.id),
            end: end)
    }

    /// The pane's call: the session outlives the tray, so locking can hide the tray.
    init(contact: Contact, session: CallSession, end: @escaping () -> Void) {
        _contact = State(initialValue: contact)
        self.end = end
        _session = State(initialValue: session)
    }

    /// A call on `engine` as it is: for tests and `CallShow`, which mustn't reach a microphone.
    init(contact: Contact, engine: any CallEngine, end: @escaping () -> Void = {}, now: @escaping () -> Date = { .now })
    {
        let session = CallSession(engine: engine)
        session.hooks.now = now
        self.init(contact: contact, session: session, end: end)
    }

    private var call: any CallEngine { session.call }

    /// Whether the pane's call goes on as its chat's readiness changes. A chat that fails mid-call
    /// (its sign-in gone, its Bot deleted) takes the box and the tray with it, which ends the call;
    /// left on, the chat coming back built a new tray, and a new call took the microphone unasked.
    static func goesOn(_ calling: Bool, chatReady: Bool) -> Bool { calling && chatReady }

    /// Around the row's controls, as around the box's: the box's one-line height.
    private var inset: CGFloat { Theme.zoomed(metrics.inset, for: dynamicTypeSize) }

    /// The Mac's band at this size, without its hairline or a notice: for what has to know it
    /// before the tray is laid out (the pointer's hold, `MessageBox`).
    static func bandHeight(for size: DynamicTypeSize) -> CGFloat {
        Theme.zoomed(MessageBoxMetrics.buttonSize, for: size) + 2 * Theme.zoomed(TrayMetrics.mac.inset, for: size)
    }

    var body: some View {
        VStack(spacing: 0) {
            // The notice comes and goes as the tray does, so the chat moves with it.
            RevealSlot(shows: line != nil) {
                if let line {
                    VStack(spacing: 0) {
                        lineView(line)
                        Hairline()
                    }
                }
            }
            row
        }
        // GPT-Live's media runs in a web view that has to be on screen.
        .background {
            if let live = call as? LiveCall { LiveCallHost(webView: live.webView) }
        }
        .animation(reduceMotion ? .easeInOut(duration: 0.15) : .smooth(duration: 0.25), value: line)
        .task {
            session.services = .init(voiceLive: voiceLive, transcriber: transcriber, speaker: speaker)
            if !(await session.begin()) { settingsOpen = true }
            #if DEBUG
                if ProcessInfo.processInfo.environment["USUALBOT_SHOW_CALL_SETTINGS"] == "1" { settingsOpen = true }
            #endif
        }
        // The call has the microphone: nothing is read aloud until it ends. The gateway link
        // stays up while the call is live.
        .onAppear { session.appeared(callLinkHold) }
        // However it ends (End, ⇧⌘H, another chat, the window closing), a call that came up
        // leaves its line in its own chat, once (`CallSession.finish`). On iPhone, locking or
        // switching apps can hide the tray while the call goes on. If the tray is removed for
        // any other reason, the session's end (`CallSession.finish`, also from its deinit) is
        // what stops the microphone.
        .onDisappear {
            #if os(iOS)
                if scenePhase == .background { return }
            #endif
            session.finish()
            popUp?.content = nil
        }
        #if os(macOS)
            // A Mac call doesn't go on in the background.
            .onChange(of: scenePhase) { _, phase in if phase == .background { hangUp() } }
        #else
            .onChange(of: scenePhase) { _, phase in
                Diagnostics.note(
                    "call.away",
                    "phase=\(phase == .background ? "background" : "front") locked=\(!UIApplication.shared.isProtectedDataAvailable)"
                )
            }
        #endif
        .onChange(of: session.hearing?.notice) { _, notice in
            guard let notice else { return }
            AccessibilityNotification.Announcement(notice.text(gateway: call is GatewayCall)).post()
        }
        .onChange(of: call.phase) { _, phase in session.phaseChanged(phase) }
        .onChange(of: session.state) { _, state in Trace.event("call.state", "state=\(state)") }
        .onChange(of: call.levels) { _, levels in
            heard.append(call.phase == .listening && !call.muted ? levels.last ?? 0 : 0)
            if heard.count > 200 { heard.removeFirst(heard.count - 200) }
        }
        .onChange(of: settingsOpen, initial: true) { was, open in
            #if os(macOS)
                if open, let gear = gearView.view, let tray = trayView.view {
                    let mid = gear.convert(CGPoint(x: gear.bounds.midX, y: gear.bounds.midY), to: tray)
                    popUp?.gearFromTrailing = tray.bounds.maxX - mid.x
                }
                popUp?.content = open ? AnyView(settings) : nil
                if open { voiceOver = .settings } else if was { voiceOver = .gear }
            #else
                // The sheet takes VoiceOver in; the gear gets it back.
                if was, !open { voiceOver = .gear }
            #endif
        }
        #if os(iOS)
            // Over the chat, sized to the content: the call goes on under it, and the gear says it's open.
            .sheet(isPresented: $settingsOpen) {
                PhoneTraySettings(session: session, tint: voiceTint) { settingsOpen = false }
            }
        #endif
        #if os(macOS)
            // As a pop-up does: Esc or a click anywhere else closes it, and the click goes on.
            .onKeyEvents([.keyDown, .leftMouseDown, .rightMouseDown], enabled: settingsOpen) { event in
                if event.type == .keyDown {
                    guard event.keyCode == 53 else { return false }
                    settingsOpen = false
                    return true
                }
                if !Self.contains(gearView, event), !Self.contains(settingsView, event) { settingsOpen = false }
                return false
            }
            .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { note in
                if (note.object as? NSWindow) === gearView.view?.window { settingsOpen = false }
            }
        #endif
    }

    #if os(macOS)
        private static func contains(_ box: ViewProbe.Box, _ event: NSEvent) -> Bool {
            guard let view = box.view, view.window === event.window else { return false }
            return view.bounds.contains(view.convert(event.locationInWindow, from: nil))
        }
    #endif

    private var row: some View {
        // Never wider than it's offered (`CallBarRow`): the dots give way, then the avatar.
        CallBarRow(
            roomy: .init(
                leading: inset, trailing: inset, gap: Theme.zoomed(metrics.gap, for: dynamicTypeSize),
                buttonGap: Theme.zoomed(metrics.buttonGap, for: dynamicTypeSize)),
            tight: metrics.tight
        ) {
            AgentAvatar(contact: still, size: metrics.avatar ?? buttonSize).hidesWhenSqueezed().callBarRole(.avatar)
            TrayVoice(look: voiceLook, heard: heard, tint: voiceTint)
                .frame(idealWidth: 10_000, maxWidth: .infinity)
                .zoomedFrame(height: 26)
                // As tall as the buttons, so VoiceOver reads it first on iPhone, which orders the
                // row by where each element's top is.
                .frame(height: buttonSize)
                .accessibilityElement()
                .accessibilityLabel(Text(session.status(agentName: contact.name)))
                .callBarRole(.dots)
            TrayTimer(clock: session.clock, showing: timerShowing)
                .callBarRole(.pill)
            TrayButton(
                systemImage: "gearshape", label: String(localized: "Call settings"),
                look: settingsOpen ? .selected : .plain
            ) { settingsOpen.toggle() }
            .accessibilityAddTraits(settingsOpen ? .isSelected : [])
            .accessibilityValue(settingsOpen ? Text("Open") : Text(""))
            .accessibilityFocused($voiceOver, equals: .gear)
            #if os(macOS)
                .background(ViewProbe(box: gearView))
            #endif
            .callBarRole(.button)
            TrayButton(
                systemImage: call.muted && !failed ? "mic.slash" : "mic",
                label: call.muted && !failed ? String(localized: "Unmute") : String(localized: "Mute"),
                // A failed call has nothing to mute.
                look: failed ? .off : call.muted ? .on : .plain
            ) { session.call.muted.toggle() }
            .accessibilityAddTraits(call.muted && !failed ? .isSelected : [])
            .callBarRole(.button)
            TrayButton(
                systemImage: "phone.down.fill", label: String(localized: "End call"), look: .end,
                shortcut: "⇧⌘H", action: hangUp
            )
            // Not Esc, which also closes menus and cancels a reply: a missed one would hang up.
            .keyboardShortcut("h", modifiers: [.command, .shift])
            .callBarRole(.button)
        }
        .padding(.vertical, inset)
        #if os(macOS)
            .background(ViewProbe(box: trayView))
        #endif
    }

    private var failed: Bool {
        if case .failed = call.phase { return true }
        return session.engineProblem != nil
    }

    private var timerShowing: TrayTimer.Showing {
        if failed { return .failed }
        return call.phase == .starting ? .connecting : .time
    }

    /// Mac: the call's settings, from the gear, in an opaque popover over the box.
    private var settings: some View {
        TraySettings(session: session, tint: voiceTint, gearFromTrailing: popUp?.gearFromTrailing)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Call settings"))
            .accessibilityFocused($voiceOver, equals: .settings)
            #if os(macOS)
                .background(ViewProbe(box: settingsView))
            #endif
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

    /// After a failure only back to where you came from; for a notice wherever the gateway can
    /// hear.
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
        settingsOpen = false
        // The line comes in with the tray's going, not after it (`onDisappear`).
        session.finish()
        end()
    }
}

/// Holds the gateway link while a call is live (`AppModel.beginCall` / `endCall`). Tests leave
/// the defaults, which do nothing.
struct CallLinkHold {
    var begin: @MainActor () -> Void = {}
    var end: @MainActor () -> Void = {}
}

extension EnvironmentValues {
    @Entry var callLinkHold = CallLinkHold()
}

/// The call's settings (`CallSettingsPanel`), kept up to date with the engine the call is on.
private struct TraySettings: View {
    let session: CallSession
    let tint: Color
    var gearFromTrailing: CGFloat? = nil

    var body: some View {
        let call = session.call
        let panel = CallSettingsPanel(
            engine: session.settingsEngine, liveStatus: session.settingsLiveStatus, tint: tint,
            languageChanged: { (call as? VoiceCall)?.languageChanged() },
            engineChanged: { Task { await session.restart() } }
        )
        #if os(macOS)
            CallSettingsPopUp(gearFromTrailing: gearFromTrailing) { panel }
        #else
            panel
        #endif
    }
}

#if os(iOS)
    /// iPhone: the call's settings in a sheet sized to its content. A pop-up over the box would
    /// cover the chat on a phone.
    private struct PhoneTraySettings: View {
        let session: CallSession
        let tint: Color
        let close: () -> Void
        @State private var height: CGFloat = 320

        var body: some View {
            VStack(spacing: 0) {
                ZStack {
                    Text("Call Settings")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Theme.ink)
                    HStack {
                        Spacer()
                        Button(action: close) {
                            Image(systemName: "xmark")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(Theme.ink)
                                .frame(width: 44, height: 44)
                                .background(Circle().fill(Theme.bubble))
                                .contentShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .frame(width: 44, height: 44)
                        .accessibilityLabel(Text("Close"))
                    }
                }
                // The ✕ is a 44 pt circle whose centre sits 35 pt below the sheet's top.
                .padding(.top, 13)
                .padding(.horizontal, 8)
                TraySettings(session: session, tint: tint)
            }
            .padding(.bottom, 8)
            .onGeometryChange(for: CGFloat.self, of: \.size.height) { height = $0 }
            .presentationDetents([.height(height)])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(36)
            .animation(.smooth(duration: 0.25), value: height)
        }
    }
#endif

/// The tray's sizes, which line up with the box's (`MessageBox`): the room around its controls,
/// the gaps, the Bot's picture and the time's type. The Mac's grow with its zoom; on iPhone the
/// buttons and the picture follow the box's buttons, which grow with Dynamic Type
/// (`composerButtonSize`). The gaps keep the bars clear of the picture and the time by 12 pt.
struct TrayMetrics: Equatable {
    var inset: CGFloat
    var gap: CGFloat
    var buttonGap: CGFloat
    /// The picture at actual size, which `AgentAvatar` zooms; `nil` for the box's button size.
    var avatar: CGFloat?
    var timerFont: CGFloat
    /// Squeezed (`CallBarRow`), not zoomed: the Mac's are the row's own.
    var tight: CallBarRow.Spacing

    static let mac = TrayMetrics(
        inset: 8, gap: 12, buttonGap: 8, avatar: MessageBoxMetrics.buttonSize, timerFont: 13, tight: CallBarRow.tight)
    /// The box's 6 pt inset around 34 pt buttons: a 46 pt band.
    static let phone = TrayMetrics(
        inset: 6, gap: 12, buttonGap: 8, avatar: nil, timerFont: 15, tight: .init(leading: 6, trailing: 6, gap: 4))
    #if os(iOS)
        static let platform = phone
    #else
        static let platform = mac
    #endif
}

extension EnvironmentValues {
    /// The platform's, or the iPhone's in a Mac test, which can't lay out an iPhone.
    @Entry var trayMetrics = TrayMetrics.platform
}
