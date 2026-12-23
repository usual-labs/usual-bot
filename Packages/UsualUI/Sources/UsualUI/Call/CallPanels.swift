import HermesKit
import SwiftUI

/// The engine, and for on-device calls voice, speed and language; kept between calls.
struct CallSettingsPanel: View {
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
struct TranscriptPanel: View {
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
