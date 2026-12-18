import SwiftUI

/// A strip above the message box after “Allow in this chat”: what you allowed, so a wider allow
/// isn't forgotten once its card has gone. Clicking it opens What You've Allowed. There's no Turn
/// off: Hermes has no call to take a session approval back (it ends when the chat is compressed or
/// the gateway restarts), so ✕ only hides the line, and that list can bring it back.
struct AllowedInChat: View {
    let commands: [String]
    let hide: () -> Void
    /// Opens What You've Allowed; `nil` where there's no sheet to open.
    var open: (() -> Void)? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let open {
                Button(action: open) { line }
                    .buttonStyle(.clickable)
                    .tip(
                        "Shows what you've allowed. Hermes keeps this until the chat is compressed or the gateway restarts."
                    )
            } else {
                line.tip(
                    "Hermes keeps this until the chat is compressed or the gateway restarts. It can't be turned off sooner."
                )
            }
            Spacer(minLength: 0)
            Button(action: hide) {
                Image(systemName: "xmark")
                    .zoomedFont(size: 10, weight: .semibold)
                    .zoomedFrame(width: 22, height: 22)
                    .contentShape(Rectangle())
                    .touchTarget(width: 22, height: 22)
            }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(.secondary)
            .macTip("Hide", hint: false)
            .accessibilityLabel(Text("Hide"))
            .accessibilityHint(Text("Hides this line. What you allowed stays allowed, and listed."))
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private var line: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "checkmark.shield")
                .zoomedFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
            Text(verbatim: text)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .truncationMode(.middle)
                .multilineTextAlignment(.leading)
        }
        .contentShape(Rectangle())
    }

    private var text: String {
        let listed = commands.map { "“\($0)”" }.formatted(.list(type: .and))
        return String(localized: "Allowed in this chat: \(listed) and commands like it")
    }
}
