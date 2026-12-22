import SwiftUI

extension View {
    /// A bar pinned over a chat or room's conversation, which scrolls on behind it. The bar gets
    /// exactly the pane's width: one whose content asks for more (the call bar did, 408 pt on a
    /// 402 pt phone) is clipped at the pane's sides instead of widening the conversation and the
    /// message box with it, which re-wrapped every message as the bar came and went. Anything
    /// clipped here is still a bug in that bar: fix it there. `clips: false` keeps the width but
    /// lets the content draw past the sides, for a bar that moves there on purpose.
    func paneBar(edge: VerticalEdge, clips: Bool = true, @ViewBuilder content: () -> some View) -> some View {
        safeAreaBar(edge: edge, spacing: 0) {
            content().frame(minWidth: 0, maxWidth: .infinity).clipShape(SidesOnly(clips: clips))
        }
    }
}

/// Clips at the left and right edges only: above and below, glass and menus draw as they would.
private struct SidesOnly: Shape {
    let clips: Bool

    func path(in rect: CGRect) -> Path {
        Path(rect.insetBy(dx: clips ? 0 : -10_000, dy: -10_000))
    }
}
