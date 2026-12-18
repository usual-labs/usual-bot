#if os(macOS)
    import HermesKit
    import SwiftUI
    import UsualUI

    /// Settings › Push to Talk: the key, who hears you, and whether the reply is read aloud.
    /// Input Monitoring is asked for when a key is chosen, and this says how to turn it on if
    /// it's off.
    struct PushToTalkSettings: View {
        let key: PushToTalkKey
        @AppStorage(PushToTalk.recipientKey) private var recipient = ""
        @AppStorage(PushToTalk.readsReplyKey) private var readsReply = false

        var body: some View {
            Section {
                Picker(
                    "Hold to talk",
                    selection: Binding(get: { key.key }, set: { key.choose($0) })
                ) {
                    Text("Off").tag(HoldKey.Key?.none)
                    ForEach(HoldKey.Key.allCases) { choice in
                        Text(choice.label).tag(HoldKey.Key?.some(choice))
                    }
                }
                .clickable()
                if key.key != nil {
                    Picker("Send to", selection: $recipient) {
                        Text("Quick Message's last Bot").tag("")
                        if key.talk.pickIsMissing(recipient) {
                            Text("A Bot that's gone").tag(recipient)
                        }
                        ForEach(key.recipients) { contact in
                            Text(contact.name).tag(contact.id)
                        }
                    }
                    .clickable()
                    Toggle("Read Bot replies aloud", isOn: $readsReply)
                    permission
                }
            } header: {
                Text("Push to Talk")
            } footer: {
                Text(footer)
            }
            .onAppear { key.refresh() }
        }

        @ViewBuilder private var permission: some View {
            if !key.isAllowed {
                VStack(alignment: .leading, spacing: 8) {
                    Text(
                        "Needs Input Monitoring to notice the key in other apps."
                    )
                    .foregroundStyle(Theme.danger)
                    Button("Open Input Monitoring") { key.openSystemSettings() }
                        .clickable()
                }
            } else if !key.isWatching {
                Text(
                    "Input Monitoring is on. Quit and reopen Usual Bot to use the key."
                )
                .foregroundStyle(Theme.danger)
            }
        }

        private var footer: String {
            guard let chosen = key.key else {
                return String(
                    localized:
                        "Hold a key to talk to a Bot from any app; let go to send. Usual Bot watches only that key, and the microphone is on only while you hold it."
                )
            }
            var text = String(
                localized:
                    "Hold \(chosen.shortLabel) and talk, then let go to send. Esc cancels. Voice › Dictation sets who hears you."
            )
            if chosen == .fn {
                text += " "
                text += String(
                    localized:
                        "If Fn also opens emoji or dictation, set System Settings › Keyboard › Press 🌐 key to Do Nothing."
                )
            }
            return text
        }
    }
#endif
