import HermesKit
import SwiftUI

/// The pages behind a reply: what its turn's searches found and the pages it read
/// (`ThreadState.sources`), as a row of cards under it with each one's title and site. A card
/// shows what the Bot read there and opens the page. The cards start folded behind one line
/// that says how many there are: open, they took a lot of a chat for something read now and then.
struct SourcesRow: View {
    let sources: [WebSource]
    /// Kept while the message stays built: the Mac's conversation isn't lazy and keeps its recent
    /// chats built, so scrolling keeps it. A chat built again, or opened again on iPhone, starts folded.
    @State private var isExpanded = false
    @State private var open: WebSource?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SourcesToggle(count: sources.count, isExpanded: isExpanded) {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { isExpanded.toggle() }
            }
            // Folded, the cards aren't built, so VoiceOver and the keyboard don't reach them.
            if isExpanded {
                cards.transition(.opacity)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Sources"))
    }

    private var cards: some View {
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

    /// Each card anchors its own popover, so it points at the card tapped.
    private func popoverBinding(for source: WebSource) -> Binding<WebSource?> {
        Binding(get: { open == source ? open : nil }, set: { if $0 == nil, open == source { open = nil } })
    }
}

/// The line that opens and folds a reply's sources: "Sources · 5" and an arrow that turns down
/// when they show.
private struct SourcesToggle: View {
    let count: Int
    let isExpanded: Bool
    let toggle: () -> Void
    #if os(macOS)
        @State private var isHovering = false
        /// A window behind others still tracks the pointer passing over it.
        @Environment(\.appearsActive) private var appearsActive
    #endif

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 4) {
                Text("Sources")
                    .scaledFont(size: 12, weight: .semibold)
                Text(verbatim: "· \(count)")
                    .scaledFont(size: 12)
                    .monospacedDigit()
                Image(systemName: "chevron.right")
                    .scaledFont(size: 9, weight: .semibold)
                    .rotationEffect(.degrees(isExpanded ? 90 : 0))
            }
            .foregroundStyle(Theme.secondaryInk)
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            #if os(macOS)
                .background(isHovering && appearsActive ? Theme.selection.opacity(0.5) : .clear, in: Capsule())
                .animation(.easeOut(duration: 0.1), value: isHovering)
                // Not `onHover`, which slows every frame of a scroll (`ConversationUpkeepTests`).
                .onPointer { isHovering = $0 }
            #endif
            .contentShape(Capsule())
            // One short line, but a full-size target for a finger.
            .touchTarget(width: 44, height: 22)
        }
        .buttonStyle(.clickable)
        // The words line up with the cards; the hover highlight reaches past them.
        .padding(.leading, -6)
        .accessibilityLabel(Text("Sources"))
        .accessibilityValue(isExpanded ? Text("\(count), expanded") : Text("\(count), collapsed"))
        .accessibilityHint(isExpanded ? Text("Hides the pages") : Text("Shows the pages the Bot searched and read"))
        .accessibilityAddTraits(.isHeader)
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
