import SwiftUI

/// Load earlier messages, at the top of what's built: a hairline across the column with a small
/// pill in its middle. The pill hugs its label; the hit area is the taller row across the pill.
struct LoadEarlierMessagesButton: View {
    var loading: Bool
    var action: () -> Void
    @Environment(\.displayScale) private var displayScale

    /// The pill's height at the default text size. It grows with the label.
    static var pillHeight: CGFloat {
        #if os(iOS)
            30
        #else
            22
        #endif
    }

    /// The pressable row, taller than the pill it centres.
    static var hitHeight: CGFloat {
        #if os(iOS)
            44
        #else
            28
        #endif
    }

    private var labelSize: CGFloat {
        #if os(iOS)
            13
        #else
            11
        #endif
    }

    private var arrowSize: CGFloat {
        #if os(iOS)
            11
        #else
            9
        #endif
    }

    var body: some View {
        HStack(spacing: 8) {
            hairline
            Button(action: action) {
                pill.accessibilityHidden(true)
            }
            .buttonStyle(LoadEarlierPillStyle())
            .fixedSize()
            .allowsHitTesting(!loading)
            .accessibilityLabel(Text(loading ? "Loading earlier messages" : "Load earlier messages"))
            .accessibilityAddTraits(.isButton)
            hairline
        }
        .frame(maxWidth: .infinity)
    }

    private var hairline: some View {
        Rectangle()
            .fill(Theme.border)
            .frame(height: 1 / max(displayScale, 1))
            .frame(maxWidth: .infinity)
    }

    /// Resting and loading share one width: the resting label stays in the layout, hidden.
    private var pill: some View {
        ZStack {
            label(loading: false)
                .opacity(loading ? 0 : 1)
            label(loading: true)
                .opacity(loading ? 1 : 0)
        }
        // Both labels stay in the layout so the pill keeps its width. VoiceOver hears only the button.
        .accessibilityHidden(true)
        .padding(.horizontal, 12)
        .zoomedFrame(minHeight: Self.pillHeight)
        .background(Theme.bubble, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.border, lineWidth: 1))
        #if os(macOS)
            .hoverHighlight(in: Capsule())
        #endif
        .zoomedFrame(minHeight: Self.hitHeight)
        .contentShape(Rectangle())
    }

    private func label(loading: Bool) -> some View {
        HStack(spacing: 6) {
            if loading {
                ProgressView().controlSize(.mini)
            } else {
                Image(systemName: "arrow.up")
                    .scaledFont(size: arrowSize, weight: .semibold)
            }
            Text(loading ? "Loading" : "Load earlier messages")
                .scaledFont(size: labelSize, weight: .semibold)
                .lineLimit(1)
                .fixedSize()
        }
        .foregroundStyle(Theme.ink)
    }
}

/// The system's pressed dimming, on the pill alone.
private struct LoadEarlierPillStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.55 : 1)
            .clickable()
    }
}
