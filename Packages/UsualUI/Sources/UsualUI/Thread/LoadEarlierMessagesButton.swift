import SwiftUI

/// Load earlier messages, at the top of what's built. A real bordered button, never the ink
/// prominent one: this is never the chat's main choice.
struct LoadEarlierMessagesButton: View {
    var loading: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Text("Load earlier messages")
                    .opacity(loading ? 0 : 1)
                    .accessibilityHidden(loading)
                HStack(spacing: 6) {
                    ProgressView().controlSize(.small)
                    Text("Loading")
                }
                .opacity(loading ? 1 : 0)
                .accessibilityHidden(!loading)
            }
            #if os(iOS)
                .frame(minHeight: 44)
            #endif
        }
        .cardButton()
        #if os(iOS)
            .controlSize(.large)
        #endif
        .foregroundStyle(Theme.ink)
        .allowsHitTesting(!loading)
        .accessibilityLabel(Text(loading ? "Loading earlier messages" : "Load earlier messages"))
        .accessibilityAddTraits(.isButton)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 4)
    }
}
