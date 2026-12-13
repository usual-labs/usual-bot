#if os(iOS)
    import SwiftUI

    /// iPhone: the pane's colour behind a chat's top bars, fading out towards the conversation, as
    /// in Grok's phone app. The soft scroll edge alone left text sharp under the status bar. Solid
    /// at the screen's edge, so the clock and the bar stay readable. The message box has
    /// `ComposerFloor` instead.
    struct EdgeScrim: View {
        var body: some View {
            LinearGradient(
                stops: [
                    .init(color: Theme.pane, location: 0),
                    .init(color: Theme.pane.opacity(0.85), location: 0.4),
                    // The pane's own colour gone clear: plain `.clear` greys the middle in light mode.
                    .init(color: Theme.pane.opacity(0), location: 1),
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    extension View {
        /// Over the conversation, under the navigation bar: the scrim fills the top safe area (the
        /// status bar and the bar with the name), ending where the conversation starts, so it stays
        /// off the call bar below.
        func topEdgeScrim() -> some View {
            overlay {
                GeometryReader { proxy in
                    EdgeScrim().frame(height: proxy.safeAreaInsets.top)
                }
                .ignoresSafeArea(.container, edges: .top)
                .allowsHitTesting(false)
            }
        }
    }
#endif
