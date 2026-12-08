import SwiftUI

/// iPhone: a fold you open near the bottom of a chat asks the conversation to bring what it opened
/// into sight, so it doesn't open under the message box and the bars above it. Following the
/// newest message already shows it; this is for a chat scrolled a little way up. An object, so a
/// request redraws only the conversation that scrolls for it (`ConversationScroll`).
@MainActor @Observable final class FoldReveal {
    /// The opened fold's frame, in the conversation's content (`space`).
    var frame: CGRect?

    nonisolated static let space = "conversationContent"
}

extension EnvironmentValues {
    /// Where a fold asks to be shown once open; `nil` outside an iPhone conversation.
    @Entry var foldReveal: FoldReveal? = nil
}

extension View {
    /// Once `pending` is set, measures this view after the layout that set it and asks the
    /// conversation to show it. Measures nothing otherwise: a reader on every fold would run for
    /// each one whenever anything above it changed height.
    func revealsInConversation(_ pending: Binding<Bool>) -> some View {
        modifier(RevealsInConversation(pending: pending))
    }
}

private struct RevealsInConversation: ViewModifier {
    @Binding var pending: Bool
    @Environment(\.foldReveal) private var reveal

    func body(content: Content) -> some View {
        content.background {
            if pending, let reveal {
                Color.clear.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named(FoldReveal.space))
                } action: { frame in
                    pending = false
                    reveal.frame = frame
                }
            }
        }
    }
}
