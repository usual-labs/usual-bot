import HermesKit
import SwiftUI

struct VoiceSettings: View {
    let model: AppModel
    @AppStorage(CallSettings.engineKey) private var engine = ""
    @AppStorage(CallSettings.voiceKey) private var deviceVoice = ""
    @AppStorage(CallSettings.speedKey) private var speed = 1.0
    @AppStorage(CallSettings.languageKey) private var language = ""
    @AppStorage(DictationSettings.engineKey) private var dictationEngine = ""
    @State private var confirmsVoice = false
    @State private var confirmsDictation = false

    private var voice: AllBotsVoice { model.voice }
    private var gatewayOpen: Bool { model.link.isOnline && voice.writing == nil }

    var body: some View {
        Section {
            Picker("Voice", selection: voiceChoice) {
                ForEach(voice.voiceChoices, id: \.self) { choice in
                    Text(AllBotsVoice.displayVoice(choice)).tag(choice)
                }
            }
            .clickable()
            .disabled(!gatewayOpen)
            differs(voice.voiceDiffers, kind: .voice)
            Picker("Speed", selection: $speed) {
                ForEach(CallSettings.speeds, id: \.self) { speed in
                    Text(speed.formatted(.number.precision(.fractionLength(0...2))) + "×").tag(speed)
                }
            }
            .clickable()
            .disabled(voice.writing != nil)
            Picker("Dictation", selection: dictationChoice) {
                Text("On-device").tag(Choice.onDevice)
                if voice.offersAutomaticDictation || dictationChoice.wrappedValue == .automatic {
                    Text("Gateway, Automatic").tag(Choice.automatic)
                        .disabled(!model.link.isOnline)
                }
                ForEach(AllBotsVoice.dictationProviders, id: \.self) { provider in
                    Text("Gateway, \(AllBotsVoice.displayProvider(provider))").tag(Choice.provider(provider))
                        .disabled(!model.link.isOnline)
                }
            }
            .clickable()
            .disabled(voice.writing != nil)
            differs(voice.dictationDiffers, kind: .dictation)
            unreadLines
            progress
            failure
            if !model.link.isOnline {
                Text("Offline. Change voices when the gateway is back.")
                    .foregroundStyle(Theme.secondaryInk)
            }
        } header: {
            Text("Voice and dictation")
        } footer: {
            Text(dictationFooter)
        }
        Section {
            Picker("Call engine", selection: $engine) {
                Text("Automatic").tag("")
                Text("On-device").tag("apple")
                Text("Gateway").tag(CallSettings.gateway)
                Text("GPT-Live").tag("gpt-live")
            }
            .clickable()
            Picker("Language", selection: $language) {
                Text("Follow System").tag("")
                ForEach(CallSettings.languages, id: \.identifier) { locale in
                    Text(CallSettings.name(of: locale)).tag(locale.identifier)
                }
            }
            .clickable()
        } header: {
            Text("Voice calls")
        } footer: {
            Text("Automatic uses GPT-Live when your gateway has it, otherwise On-device.")
        }
        Section {
            Picker("Device voice", selection: $deviceVoice) {
                Text("Best available").tag("")
                ForEach(CallSettings.voices(for: CallSettings.language), id: \.identifier) { voice in
                    Text(voice.name).tag(voice.identifier)
                }
            }
            .clickable()
        } header: {
            Text("On this device")
        }
        .onChange(of: language) { deviceVoice = "" }
        .task {
            model.syncVoiceBots()
            await voice.refresh()
            #if DEBUG
                if model.demoVoiceConfirmOnOpen { confirmsVoice = true }
                if model.demoVoiceWriteOnOpen { await voice.setVoice("en-US-JennyNeural") }
            #endif
        }
        .onChange(of: botIDs) {
            model.syncVoiceBots()
            if voice.writing == nil { Task { await voice.refresh() } }
        }
        // An alert, so iPhone shows Cancel beside Use for All; a confirmation dialog there is a
        // popover with only the action.
        .alert(voiceConfirm, isPresented: $confirmsVoice) {
            Button("Use for All") { Task { await voice.useVoiceForAll() } }
            Button("Cancel", role: .cancel) {}
        }
        .alert(dictationConfirm, isPresented: $confirmsDictation) {
            Button("Use for All") { Task { await voice.useDictationForAll() } }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var botIDs: [String] {
        (model.contacts + model.hiddenBots).filter { $0.kind == .agent }.map(\.id)
    }

    private var voiceChoice: Binding<String> {
        Binding(
            get: { voice.spoken?.voice ?? "en-US-AriaNeural" },
            set: { choice in Task { await voice.setVoice(choice) } })
    }

    private enum Choice: Hashable {
        case onDevice, automatic, provider(String)
    }

    private var dictationChoice: Binding<Choice> {
        Binding(
            get: {
                if dictationEngine != DictationSettings.gateway { return .onDevice }
                switch voice.dictation {
                case .provider(let provider): return .provider(provider)
                default: return .automatic
                }
            },
            set: { choice in
                switch choice {
                case .onDevice:
                    dictationEngine = ""
                    voice.noteOnDeviceDictation()
                case .automatic:
                    guard model.link.isOnline else { return }
                    dictationEngine = DictationSettings.gateway
                    voice.noteAutomaticDictation()
                case .provider(let provider):
                    guard model.link.isOnline else { return }
                    dictationEngine = DictationSettings.gateway
                    Task { await voice.setDictationProvider(provider) }
                }
            })
    }

    private var dictationFooter: String {
        var text = String(localized: "Every Bot speaks and hears with these.")
        if dictationEngine == DictationSettings.gateway {
            text += " " + String(localized: "Your voice goes to your gateway's speech-to-text, which may cost money.")
        }
        return text
    }

    private enum Differs { case voice, dictation }

    @ViewBuilder private func differs(_ bots: [AllBotsVoice.Bot], kind: Differs) -> some View {
        if !bots.isEmpty {
            let names = AllBotsVoice.named(bots)
            let line =
                kind == .voice
                ? (bots.count == 1
                    ? String(localized: "\(names) uses another voice.")
                    : String(localized: "\(names) use another voice."))
                : (bots.count == 1
                    ? String(localized: "\(names) uses another dictation.")
                    : String(localized: "\(names) use another dictation."))
            VStack(alignment: .leading, spacing: 6) {
                Text(line)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Use for All") {
                    if kind == .voice { confirmsVoice = true } else { confirmsDictation = true }
                }
                .disabled(!gatewayOpen)
                .accessibilityLabel(
                    kind == .voice
                        ? String(localized: "Use this voice for all Bots")
                        : String(localized: "Use this dictation for all Bots"))
            }
        }
    }

    @ViewBuilder private var unreadLines: some View {
        ForEach(voice.unread) { bot in
            Text("Couldn't read \(bot.name)'s settings.")
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var progress: some View {
        if let writing = voice.writing {
            Text("Setting for \(writing.current) of \(writing.total) Bots")
                .foregroundStyle(Theme.secondaryInk)
        }
    }

    @ViewBuilder private var failure: some View {
        if let result = voice.lastWrite {
            VStack(alignment: .leading, spacing: 6) {
                Text(result.summary)
                Button("Try Again") { Task { await voice.tryAgain() } }
                    .disabled(!gatewayOpen)
                ForEach(result.failures) { failure in
                    Text(failure.line)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var voiceConfirm: String {
        let names = AllBotsVoice.named(voice.voiceDiffers)
        let spoken = AllBotsVoice.displayVoice(voice.spoken?.voice ?? "")
        return String(localized: "\(names) will use \(spoken) too.")
    }

    private var dictationConfirm: String {
        let names = AllBotsVoice.named(voice.dictationDiffers)
        let heard: String
        switch voice.dictation {
        case .provider(let provider): heard = AllBotsVoice.displayProvider(provider)
        default: heard = String(localized: "Automatic")
        }
        return String(localized: "\(names) will use \(heard) too.")
    }
}
