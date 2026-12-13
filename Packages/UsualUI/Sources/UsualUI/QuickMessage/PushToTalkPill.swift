import SwiftUI

/// The floating pill while push-to-talk listens: who it's for, the words so far over the
/// waveform, and how to send or cancel; then a moment of "Sent" or why it didn't go. The red dot
/// says the microphone is on, beside the system's own indicator.
public struct PushToTalkPill: View {
    let talk: PushToTalk
    /// The key's name, for "Let go of Right ⌥ to send".
    let keyName: String

    public init(talk: PushToTalk, keyName: String) {
        self.talk = talk
        self.keyName = keyName
    }

    public var body: some View {
        HStack(alignment: .center, spacing: 12) {
            icon
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                detail
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .frame(width: 420)
        .glassEffect(.regular, in: Capsule())
        .tint(Theme.ink)
        .animation(.smooth(duration: 0.2), value: talk.phase)
        .accessibilityElement(children: .combine)
        // Its own panel's root: Light or Dark from Settings, but not View › Zoom, as the panel's
        // size is fixed.
        .appPreferences(zooms: false)
    }

    @ViewBuilder private var icon: some View {
        switch talk.phase {
        case .idle, .listening:
            Image(systemName: "mic.fill")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Theme.ink)
                .overlay(alignment: .topTrailing) {
                    Circle().fill(.red).frame(width: 7, height: 7).offset(x: 4, y: -3)
                }
                .accessibilityLabel(Text("Microphone on"))
        case .sending:
            ProgressView().controlSize(.small)
        case .sent:
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 18))
                .foregroundStyle(Theme.ink)
                .accessibilityHidden(true)
        case .problem:
            Image(systemName: "exclamationmark.circle")
                .font(.system(size: 18))
                .foregroundStyle(Theme.danger)
                .accessibilityHidden(true)
        }
    }

    private var title: String {
        switch talk.phase {
        case .idle, .listening: String(localized: "Listening for \(talk.recipientName)")
        case .sending: String(localized: "Sending to \(talk.recipientName)")
        case .sent: String(localized: "Sent")
        case .problem: String(localized: "Not sent")
        }
    }

    @ViewBuilder private var listening: some View {
        ZStack(alignment: .leading) {
            if talk.words.isEmpty {
                DictationWaveform(levels: talk.levels)
                    .environment(\.composerButtonSize, 18)
            }
            Text(talk.words.isEmpty ? " " : talk.words)
                .font(.system(size: 14))
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .truncationMode(.head)
        }
        Text(keyName.isEmpty ? "Let go to send · Esc cancels" : "Let go of \(keyName) to send · Esc cancels")
            .font(.system(size: 11))
            .foregroundStyle(Theme.secondaryInk)
    }

    @ViewBuilder private var detail: some View {
        switch talk.phase {
        case .idle, .listening:
            if let problem = talk.listeningProblem {
                Text(problem)
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                listening
            }
        case .sending:
            Text(talk.words)
                .font(.system(size: 14))
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .truncationMode(.head)
        case .sent(let note), .problem(let note):
            Text(note)
                .font(.system(size: 13))
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
