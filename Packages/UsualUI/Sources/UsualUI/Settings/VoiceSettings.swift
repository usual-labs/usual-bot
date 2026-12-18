import SwiftUI

struct VoiceSettings: View {
    @AppStorage(CallSettings.engineKey) private var engine = ""
    @AppStorage(CallSettings.voiceKey) private var voice = ""
    @AppStorage(CallSettings.speedKey) private var speed = 1.0
    @AppStorage(CallSettings.languageKey) private var language = ""
    @AppStorage(DictationSettings.engineKey) private var dictation = ""

    var body: some View {
        Section {
            Picker("Speech to text", selection: $dictation) {
                Text("On-device").tag("")
                Text("Gateway").tag(DictationSettings.gateway)
            }
            .clickable()
        } header: {
            Text("Dictation")
        } footer: {
            Text(
                dictation == DictationSettings.gateway
                    ? "Your voice goes to your gateway's speech-to-text, which may cost money."
                    : "Heard on this device when it can, otherwise by Apple's speech service."
            )
        }
        Section {
            Picker("Call engine", selection: $engine) {
                Text("Automatic").tag("")
                Text("On-device").tag("apple")
                Text("Gateway").tag(CallSettings.gateway)
                Text("GPT-Live").tag("gpt-live")
            }
            .clickable()
        } header: {
            Text("Voice calls")
        } footer: {
            Text(
                engine == CallSettings.gateway
                    ? "Your voice goes to your gateway's speech services, which may cost money. Its voice is set in Hermes."
                    : "Automatic uses GPT-Live when your gateway is set to it, else On-device. GPT-Live needs an OpenAI key on your gateway, and OpenAI bills the minutes."
            )
        }
        Section {
            Picker("Language", selection: $language) {
                Text("Follow System").tag("")
                ForEach(CallSettings.languages, id: \.identifier) { locale in
                    Text(CallSettings.name(of: locale)).tag(locale.identifier)
                }
            }
            .clickable()
            Picker("Voice", selection: $voice) {
                Text("Best available").tag("")
                ForEach(CallSettings.voices(for: CallSettings.language), id: \.identifier) { voice in
                    Text(voice.name).tag(voice.identifier)
                }
            }
            .clickable()
            Picker("Speaking speed", selection: $speed) {
                ForEach(CallSettings.speeds, id: \.self) { speed in
                    Text(speed.formatted(.number.precision(.fractionLength(0...2))) + "×").tag(speed)
                }
            }
            .clickable()
        } header: {
            Text("On-device speech")
        } footer: {
            Text(
                "Gateway and GPT-Live voices are set on the gateway."
            )
        }
        .onChange(of: language) { voice = "" }
    }
}
