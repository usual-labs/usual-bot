import SwiftUI

/// A table opened from its card, to read at the size of the window (`TableViewer`).
struct TableShowing: Identifiable {
    /// What a card asks to open: the table, sorted as the card shows it, and the chat's text size.
    struct Request {
        let table: MarkdownTable
        let sort: TableSort?
        /// The chat's text size, which the viewer starts at.
        var textSize: CGFloat = Theme.messageSize
        /// The window's zoom level (`Zoom.levels`), which ⌘0 goes back to.
        var level = Zoom.actualSize
    }

    let id = UUID()
    let request: Request
}

/// Opens a table over the window. One object for the window's life, so handing it down doesn't
/// draw every message again.
@MainActor final class TableViewing {
    var open: (TableShowing.Request) -> Void = { _ in }
}

extension EnvironmentValues {
    /// `nil` where nothing shows a table over the window (the ⌥Space panel): cards there have no
    /// Expand.
    @Entry var tableViewing: TableViewing? = nil
}

extension View {
    /// The window's table viewer: over the window on the Mac, as the picture viewer is, and full
    /// screen on iPhone. `isShown` follows it, for keys the window shouldn't take meanwhile.
    func tableViewer(isShown: Binding<Bool>) -> some View {
        modifier(TableViewerPresenting(isShown: isShown))
    }
}

private struct TableViewerPresenting: ViewModifier {
    @Binding var isShown: Bool
    @State private var viewing = TableViewing()
    @State private var showing: TableShowing?

    func body(content: Content) -> some View {
        content
            .environment(\.tableViewing, viewing)
            .onAppear {
                viewing.open = { [$showing] request in $showing.wrappedValue = TableShowing(request: request) }
            }
            .onChange(of: showing?.id) { isShown = showing != nil }
            #if os(macOS)
                .coversTooltips(showing != nil)
                .overlay {
                    ZStack {
                        if let showing {
                            TableViewer(showing: showing) { self.showing = nil }
                            .id(showing.id)
                            .transition(.opacity)
                        }
                    }
                    .animation(.easeOut(duration: 0.15), value: showing?.id)
                }
            #else
                .fullScreenCover(item: $showing) { showing in
                    TableViewer(showing: showing) { self.showing = nil }
                }
            #endif
    }
}
