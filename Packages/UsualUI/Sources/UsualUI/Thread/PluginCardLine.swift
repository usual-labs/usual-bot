import HermesKit
import SwiftUI

/// A card a plugin posted into the chat (`PluginCard`), as a quiet card with the plugin's name on
/// it. Nobody wrote it, so it isn't a bubble and has no message actions. Its words show as plain
/// text, not Markdown: a plugin wrote them, and a card has nothing to tap.
struct PluginCardLine: View {
    let card: PluginCard

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label {
                Text("From \(card.pluginName)").lineLimit(1)
            } icon: {
                Image(systemName: "puzzlepiece.extension")
            }
            .scaledFont(size: 12.5, weight: .medium)
            .foregroundStyle(Theme.secondaryInk)
            Text(verbatim: card.text)
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
        }
        .padding(12)
        .frame(maxWidth: Theme.bubbleWidth, alignment: .leading)
        .background(Theme.bubble.opacity(0.5), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.border)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Card from \(card.pluginName): \(card.text)"))
    }
}
