import HermesKit
import SwiftUI

/// The engine, and for on-device calls voice, speed and language; for Gateway, speed. Kept between calls.
struct CallSettingsPanel: View {
    /// Which engine the call is on. `CallShow` stands in for each one, so this isn't `call is …`.
    let engine: CallSettings.Engine
    let liveStatus: VoiceLiveStatus?
    let tint: Color
    let languageChanged: () -> Void
    let engineChanged: () -> Void
    @AppStorage(CallSettings.engineKey) private var choice = ""
    @AppStorage(CallSettings.voiceKey) private var voice = ""
    @AppStorage(CallSettings.languageKey) private var language = ""
    /// Shown speed follows the knob; the stored value is written only when the slider moves.
    @State private var speed = CallSettings.speed

    /// What the panel shows for `engine`, so tests can read the rows without hosting the view.
    struct Rows: Equatable {
        enum Speed: Equatable { case slider, ownPace }
        enum Control: Equatable { case voice, liveVoice, speed, language, engine }

        var showsVoiceMenu = false
        var showsLanguageMenu = false
        var showsLiveVoice = false
        var speed: Speed?
        var ownPaceLine: String?
        var note: String?
        var controls: [Control] = []
        var engineLast: Bool { controls.last == .engine }
    }

    static func rows(engine: CallSettings.Engine) -> Rows {
        switch engine {
        case .gateway:
            return Rows(
                speed: .slider,
                note: "Set the voice and language in Hermes. Its provider may charge you.",
                controls: [.speed, .engine])
        case .gptLive:
            return Rows(
                showsLiveVoice: true, speed: .ownPace, ownPaceLine: "This voice sets its own pace",
                note: "Voice set on the gateway. OpenAI bills by the minute.",
                controls: [.liveVoice, .speed, .engine])
        case .onDevice, .unavailable:
            // A failed GPT-Live start still shows today's on-device rows, with Engine last.
            return Rows(
                showsVoiceMenu: true, showsLanguageMenu: true, speed: .slider,
                controls: [.voice, .speed, .language, .engine])
        }
    }

    private var layout: Rows { Self.rows(engine: engine) }

    #if os(macOS)
        private let titleSize: CGFloat = 13
        private let noteSize: CGFloat = 11
        private let rowHeight: CGFloat = 28
        private let sidePad: CGFloat = 14
        private let topPad: CGFloat = 8
        private let bottomPad: CGFloat = 12
    #else
        private let titleSize: CGFloat = 17
        private let noteSize: CGFloat = 17
        private let rowHeight: CGFloat = 48
        private let sidePad: CGFloat = 16
        private let topPad: CGFloat = 8
        private let bottomPad: CGFloat = 16
    #endif

    var body: some View {
        VStack(alignment: .leading, spacing: sectionSpacing) {
            #if os(iOS)
                phoneGroup
            #else
                macRows
            #endif
            if let note = layout.note {
                Text(note)
                    .scaledFont(size: noteSize)
                    .foregroundStyle(Theme.callPanelSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, sidePad)
        .padding(.top, topPad)
        .padding(.bottom, bottomPad)
        .onChange(of: language) {
            voice = ""
            languageChanged()
        }
        .onChange(of: choice) { engineChanged() }
        .onAppear { speed = CallSettings.speed }
    }

    #if os(macOS)
        private var sectionSpacing: CGFloat { 8 }
    #else
        private var sectionSpacing: CGFloat { 22 }
    #endif

    #if os(macOS)
        @ViewBuilder private var macRows: some View {
            VStack(alignment: .leading, spacing: 4) {
                if layout.showsLiveVoice { liveVoiceRow }
                if layout.showsVoiceMenu {
                    menuRow("Voice") {
                        Picker("Voice", selection: $voice) {
                            Text("Best available").tag("")
                            ForEach(CallSettings.voices(for: CallSettings.language), id: \.identifier) { voice in
                                Text(voice.name).tag(voice.identifier)
                            }
                        }
                    }
                }
                speedBlock
                if layout.showsLanguageMenu {
                    menuRow("Language") {
                        Picker("Language", selection: $language) {
                            Text("Automatic").tag("")
                            ForEach(CallSettings.languages, id: \.identifier) { locale in
                                Text(CallSettings.name(of: locale)).tag(locale.identifier)
                            }
                        }
                    }
                }
                Rectangle().fill(Theme.callPanelHairline).frame(height: 1).accessibilityHidden(true)
                menuRow("Engine") { enginePicker }
            }
        }
    #endif

    #if os(iOS)
        /// On-device Voice and Language sit in the same inset group as Engine, above it.
        private var phoneGroup: some View {
            VStack(alignment: .leading, spacing: 22) {
                if layout.showsLiveVoice { liveVoiceRow }
                if layout.showsVoiceMenu {
                    menuRow("Voice") {
                        Picker("Voice", selection: $voice) {
                            Text("Best available").tag("")
                            ForEach(CallSettings.voices(for: CallSettings.language), id: \.identifier) { voice in
                                Text(voice.name).tag(voice.identifier)
                            }
                        }
                    }
                    .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 12))
                }
                if layout.speed != nil { speedBlock }
                VStack(spacing: 0) {
                    if layout.showsLanguageMenu {
                        menuRow("Language") {
                            Picker("Language", selection: $language) {
                                Text("Automatic").tag("")
                                ForEach(CallSettings.languages, id: \.identifier) { locale in
                                    Text(CallSettings.name(of: locale)).tag(locale.identifier)
                                }
                            }
                        }
                    }
                    menuRow("Engine") { enginePicker }
                }
                .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 12))
            }
        }
    #endif

    private var enginePicker: some View {
        Picker("Engine", selection: $choice) {
            Text("Automatic").tag("")
            Text("On-device").tag("apple")
            Text("Gateway").tag(CallSettings.gateway)
            Text("GPT-Live").tag("gpt-live")
        }
    }

    private var liveVoiceRow: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("Voice")
                .scaledFont(size: titleSize)
                .foregroundStyle(Theme.ink)
            Spacer(minLength: 8)
            Text(liveStatus.map { "\($0.voice) · \($0.model)" } ?? "")
                .scaledFont(size: titleSize)
                .foregroundStyle(Theme.callPanelSecondary)
                .multilineTextAlignment(.trailing)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(minHeight: rowHeight)
    }

    @ViewBuilder private var speedBlock: some View {
        if layout.speed == .slider {
            CallSpeedSlider(speed: $speed, tint: tint, titleSize: titleSize, noteSize: noteSize)
        } else if layout.speed == .ownPace {
            VStack(alignment: .leading, spacing: 2) {
                Text("Speed")
                    .scaledFont(size: titleSize)
                    .foregroundStyle(Theme.ink)
                Text(layout.ownPaceLine ?? "")
                    .scaledFont(size: noteSize)
                    .foregroundStyle(Theme.callPanelSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// The title and its menu side by side, or the menu under the title when they don't fit.
    private func menuRow(_ title: LocalizedStringKey, @ViewBuilder picker: () -> some View) -> some View {
        let label = Text(title).scaledFont(size: titleSize).foregroundStyle(Theme.ink)
        let menu = picker().labelsHidden().pickerStyle(.menu).tint(Theme.callPanelSecondary)
            #if os(macOS)
                .frame(minWidth: 111, minHeight: 24)
            #endif
        return ViewThatFits(in: .horizontal) {
            HStack {
                label
                Spacer(minLength: 8)
                menu
            }
            VStack(alignment: .leading, spacing: 2) {
                label
                menu
            }
        }
        .padding(
            .horizontal,
            {
                #if os(iOS)
                    14
                #else
                    0
                #endif
            }()
        )
        .frame(minHeight: rowHeight)
    }
}

/// Speed as a system slider: the value follows the knob, and each move writes `callSpeed`.
private struct CallSpeedSlider: View {
    @Binding var speed: Double
    let tint: Color
    let titleSize: CGFloat
    let noteSize: CGFloat

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Speed")
                    .scaledFont(size: titleSize)
                    .foregroundStyle(Theme.ink)
                Spacer()
                Text(CallSettings.speedLabel(speed))
                    .scaledFont(size: titleSize)
                    .foregroundStyle(Theme.ink)
            }
            Slider(
                value: Binding(
                    get: { speed },
                    set: { value in
                        let snapped = CallSettings.snappedSpeed(value)
                        speed = snapped
                        CallSettings.setSpeed(snapped)
                    }),
                in: 0.75...2, step: 0.25
            )
            .tint(tint)
            #if os(iOS)
                .frame(height: 44)
                .contentShape(Rectangle())
            #endif
            HStack {
                Text("0.75×")
                Spacer()
                Text("2×")
            }
            .scaledFont(size: noteSize)
            .foregroundStyle(Theme.callPanelSecondary)
        }
        // One adjustable element. The system slider's own value is a fraction, not "1.25 times".
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Speed"))
        .accessibilityValue(Text(CallSettings.spokenSpeed(speed)))
        .accessibilityAdjustableAction { direction in
            let next: Double
            switch direction {
            case .increment: next = CallSettings.steppedSpeed(speed, by: 1)
            case .decrement: next = CallSettings.steppedSpeed(speed, by: -1)
            @unknown default: return
            }
            speed = next
            CallSettings.setSpeed(next)
        }
    }
}
