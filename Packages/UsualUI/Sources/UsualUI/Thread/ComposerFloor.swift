import SwiftUI

/// The pane's colour behind a chat's message box and the bars above it, from the window's bottom
/// edge to their top, then fading out over `fade`, as Claude's app does. The conversation scrolls
/// under the box, and glass alone let it show through the bars, in the gaps between them and
/// below the box. Drawn over the conversation, so the conversation leaves `clearance` more room
/// under its last message, and Jump to latest sits as high as the messages end: both clear the
/// fade.
struct ComposerFloor: View {
    /// As far as the Mac header's glass reaches below its bar (`HeaderGlass.fade`).
    static let fade: CGFloat = 24
    /// Room under the last message beyond the box's own height. With the messages' 16 pt below
    /// them, the last line ends where the fade starts.
    static let clearance: CGFloat = fade - 16

    var body: some View {
        VStack(spacing: 0) {
            // The pane's own colour gone clear: plain `.clear` greys the middle in light mode.
            LinearGradient(colors: [Theme.pane.opacity(0), Theme.pane], startPoint: .top, endPoint: .bottom)
                .frame(height: Self.fade)
            Theme.pane
        }
        // Scrolling over it still scrolls the conversation.
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Something shows over the message box: a bar, a notice, the computer card. The Mac's box keeps
/// less room above it then (`ThreadPane.composerTopRoomUnderBars`), so the conversation stays as
/// close to the top bar as before and only an empty space over the box grows.
struct ShowsOverComposer: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

extension View {
    /// Marks this as shown over the message box (`ShowsOverComposer`). Only on what shows: a
    /// `false` here would hide what's marked inside.
    func showsOverComposer() -> some View {
        preference(key: ShowsOverComposer.self, value: true)
    }

    /// The floor behind this, the message box's bar, and `fade` above it. On iPhone down past
    /// the home indicator.
    func composerFloor() -> some View {
        background {
            ComposerFloor()
                .padding(.top, -ComposerFloor.fade)
                #if os(iOS)
                    .ignoresSafeArea(.container, edges: .bottom)
                #endif
        }
    }
}
