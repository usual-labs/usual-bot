import HermesKit
import SwiftUI

/// The pages behind a reply: what its turn's searches found and the pages it read
/// (`ThreadState.sources`), as a row of cards under it with each one's title and site. A card
/// shows what the Bot read there and opens the page.
struct SourcesRow: View {
    let sources: [WebSource]
    @State private var open: WebSource?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Sources")
                .scaledFont(size: 12, weight: .semibold)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(sources) { source in
                        SourceCard(source: source) { open = source }
                            .popover(item: popoverBinding(for: source)) { source in
                                SourceDetail(source: source)
                            }
                    }
                }
                .padding(.vertical, 1)
            }
            .scrollIndicators(.hidden)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Sources"))
    }

    /// Each card anchors its own popover, so it points at the card tapped.
    private func popoverBinding(for source: WebSource) -> Binding<WebSource?> {
        Binding(get: { open == source ? open : nil }, set: { if $0 == nil, open == source { open = nil } })
    }
}

private struct SourceCard: View {
    let source: WebSource
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: source.shownTitle)
                    .scaledFont(size: 12.5, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2, reservesSpace: true)
                    .multilineTextAlignment(.leading)
                Label {
                    Text(verbatim: source.site).lineLimit(1)
                } icon: {
                    Image(systemName: "globe")
                }
                .labelStyle(.titleAndIcon)
                .scaledFont(size: 11)
                .foregroundStyle(Theme.secondaryInk)
            }
            .padding(10)
            .frame(width: 180, alignment: .leading)
            .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Theme.border))
            .contentShape(RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.clickable(.plain))
        .accessibilityLabel(Text(verbatim: "\(source.shownTitle), \(source.site)"))
        .accessibilityHint(Text("Shows what the Bot read there"))
    }
}

/// A source up close: its title and address, the passage the Bot read, and a way to the page.
private struct SourceDetail: View {
    let source: WebSource
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: source.shownTitle)
                    .scaledFont(size: 15, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text(verbatim: source.url)
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(2)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
            }
            ScrollView {
                Group {
                    if let excerpt = source.excerpt {
                        Text(verbatim: excerpt)
                            .foregroundStyle(Theme.ink)
                            .textSelection(.enabled)
                    } else {
                        Text("The gateway didn't send what the Bot read here. Open the page to see it.")
                            .foregroundStyle(Theme.secondaryInk)
                    }
                }
                .scaledFont(size: 13.5)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxHeight: 280)
            HStack {
                Button("Close") { dismiss() }
                    .buttonStyle(.clickable(.bordered))
                Spacer()
                if let url = URL(string: source.url) {
                    Button("Open Page") {
                        openURL(url)
                        dismiss()
                    }
                    .buttonStyle(.clickable(.borderedProminent))
                }
            }
        }
        .padding(16)
        .frame(width: 360)
        .presentationCompactAdaptation(.sheet)
        .presentationDetents([.medium, .large])
    }
}
